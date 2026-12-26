/**
 * Cell editing: one editor element that lives inside the active cell while it is open, the
 * keyboard flow around it, validation, the `ae-grid-cell-edit` request, writes into the data,
 * and undo/redo of those writes. See "Cell editing" in INTERNALS.md.
 */
import type {
  AeGridApplyEditsResult,
  AeGridCellEditEventDetail,
  AeGridRejectedEdit,
  AeGridRowId,
} from '../types.js';
import { announce } from './announce.js';
import type {
  CellRef,
  Col,
  GridHost,
  GridLayer,
  LaidCol,
  RowSource,
  UserClearResult,
  UserEdit,
  UserEditRejection,
  // Fill and batch slice
  UserEditCheck,
  UserEditOptions,
} from './contracts.js';
import { MAX_CLEAR_CELLS, ROW_DATA } from './contracts.js';
import {
  formatEditNumber,
  parseEdit,
  sameValue,
  storageOf,
  toBigKind,
  toIsoDay,
  toStorable,
} from './edit-spec.js';
import type { BigKind, EditorSpec, Parsed, Storage } from './edit-spec.js';
import { toBigInt } from './format.js';
// Richer editors slice
import { openWidget } from './editor-widgets.js';
import type { EditorWidget } from './editor-widgets.js';
import { rowSpec, validateRich } from './editors-spec.js';
import { indicesOfIds } from './row-source.js';
import { warn } from './warn.js';

/** Undo steps kept; the oldest are dropped. */
const MAX_HISTORY_STEPS = 100;
/** Cell changes kept across all undo steps. */
const MAX_HISTORY_CELLS = 200_000;
/** Edits one `applyEdits()` call may carry. */
const MAX_BULK_EDITS = 100_000;
/** Delete clears at most this many cells at once; a larger selection is left alone. */
/** `applyEdits()` calls made before the grid rendered wait for it; at most this many. */
const MAX_QUEUED_CALLS = 100;
const MAX_REJECTED = 1000;
/** Rows Tab looks through for the next editable cell before it gives up. */
const MAX_ROW_SCAN = 100;
const MAX_NUMBER_TEXT = 64;
/** Big integers in editors: rows looked at to learn what kind of big integers a column holds. */
const BIG_SAMPLE_ROWS = 256;

/** What the element calls for its public editing methods. */
export interface EditingLayer extends GridLayer {
  apply(edits: unknown): AeGridApplyEditsResult;
  /**
   * Write values the user gave many cells at once (a paste), under the rules of each cell's
   * editor, as one undo step. Nothing is dispatched: the caller has asked already.
   */
  applyUser(
    edits: readonly UserEdit[],
    // Fill and batch slice: join the previous call's undo step, or write while edits are staged.
    options?: UserEditOptions,
  ): { applied: number; rejected: UserEditRejection[] };
  /** Cut: empty the selected cells the way Delete does, without announcing (see `GridHost.clearUserCells`). */
  clearForCut(): UserClearResult | null;
  /** Fill slice: what `applyUser` would do with one value, without writing. */
  check(edit: UserEdit): UserEditCheck;
  /** Batch slice: forget the undo and redo steps (the staged edits they describe are gone). */
  forget(): void;
  undo(fromKeyboard: boolean): boolean;
  redo(fromKeyboard: boolean): boolean;
  start(rowIndex: unknown, columnId: unknown): boolean;
  stop(cancel: boolean): boolean;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** State of a control: text, checked, or the index of the chosen option (-1 for the blank one). */
type Raw = string | boolean | number;
type Move = 'none' | 'cell' | 'down' | 'up' | 'next' | 'prev';

/** A cell to go to once the grid has settled: its row by id, and whether to edit it. */
interface Destination {
  rowId: AeGridRowId | null;
  colId: string;
  open: boolean;
}

interface EditState {
  /** View index of the row; follows the row when the view changes. */
  row: number;
  source: number;
  col: Col;
  data: RowSource;
  cell: HTMLElement;
  control: Control;
  /** The control's state when the editor opened: an untouched editor commits nothing. */
  initial: Raw;
  /** The state that was last found invalid, so the same message is not announced twice. */
  failed: Raw | undefined;
  /** The editor had focus last time anyone looked; restored after the editor is moved. */
  wantsFocus: boolean;
  /** Richer editors slice: the row's editor (`optionsFrom`) and the control built for it. */
  spec: EditorSpec;
  widget: EditorWidget | null;
}

interface Item {
  source: number;
  col: Col;
  value: unknown;
}

/** One written cell, as kept in the history. */
interface Change {
  source: number;
  colId: string;
  field: string;
  before: unknown;
  after: unknown;
}

/** The public properties of the element this layer reads. */
interface GridProps {
  editMode?: unknown;
  readOnlyField?: unknown;
  rowId?: unknown;
  locale?: unknown;
  /** The selected cell ranges (range selection slice), as the element reports them. */
  ranges?: unknown;
  whenIdle?: () => Promise<void>;
}

/** A cell range as the element reports it. */
interface RangeLike {
  startRow: number;
  endRow: number;
  startColumn: string;
  endColumn: string;
}

const isTrue = (value: unknown) => value === true || value === 1 || value === 'true';

export function editingLayer(): EditingLayer {
  let host: GridHost | null = null;
  let edit: EditState | null = null;
  /** True while this layer makes the grid paint, so `afterPaint` does not start over. */
  let painting = false;
  /** Counts up whenever a move that waits for the grid to settle is superseded. */
  let moveToken = 0;
  /** True while the editor element is moved between cells. */
  let moving = false;

  // History of writes the grid made into the current data.
  let undoStack: Change[][] = [];
  let redoStack: Change[][] = [];
  let historyCells = 0;
  let historySource: RowSource | null = null;
  let replaying = false;
  /** Fill slice: the step the latest `applyUser` call recorded; a `join` call adds to it. */
  let openStep: Change[] | null = null;

  // "Is any visible column editable", cached per layout, and the value rows were last painted with.
  let editableVersion = -1;
  let editableLayout: unknown = null;
  let editable = false;
  let paintedEditable: boolean | null = null;

  const fieldCols = new Map<string, Col>();
  /** `applyEdits()` calls made before the grid rendered, in order. */
  let queued: unknown[][] = [];

  // ---------------------------------------------------------------- the editor element

  const box = document.createElement('div');
  box.className = 'editor';
  box.setAttribute('part', 'editor');
  const input = document.createElement('input');
  const select = document.createElement('select');
  // Multi-line editor.
  const area = document.createElement('textarea');
  area.setAttribute('aria-multiline', 'true');
  area.autocomplete = 'off';
  for (const control of [input, select, area]) {
    control.className = 'editor-input';
    control.setAttribute('part', 'editor-input');
  }
  input.autocomplete = 'off';
  input.spellcheck = false;
  const message = document.createElement('div');
  message.className = 'editor-message';
  message.setAttribute('part', 'editor-message');
  message.id = 'ae-grid-editor-message';
  message.hidden = true;
  let selectSpec: EditorSpec | null = null;
  let selectBlank = false;

  const props = (h: GridHost) => h.element as unknown as GridProps;

  function locale(h: GridHost): string | undefined {
    const value = props(h).locale;
    return typeof value === 'string' && value !== '' ? value : undefined;
  }

  function hasFocus(): boolean {
    const root = box.getRootNode() as Document | ShadowRoot;
    const active = root.activeElement;
    return !!active && box.contains(active);
  }

  // ---------------------------------------------------------------- what may be edited

  /** A stand-in column for reading a field that has no column of its own. */
  function fieldCol(field: string): Col {
    let col = fieldCols.get(field);
    if (!col) {
      col = { field, path: field.includes('.') ? field.split('.') : null } as Col;
      if (fieldCols.size > 100) fieldCols.clear();
      fieldCols.set(field, col);
    }
    return col;
  }

  function flagged(h: GridHost, source: number, field: unknown): boolean {
    return (
      typeof field === 'string' && field !== '' && isTrue(h.source.value(source, fieldCol(field)))
    );
  }

  function canEdit(h: GridHost, source: number, col: Col): boolean {
    if (!col.editable || col.special) return false;
    // The row id is the row's identity; changing it would detach selection and history.
    if (col.field === props(h).rowId) return false;
    return !flagged(h, source, props(h).readOnlyField) && !flagged(h, source, col.readOnlyField);
  }

  function gridEditable(h: GridHost): boolean {
    // The columns on display can be another set altogether (the generated columns of a pivot),
    // whose layout counts its versions on its own.
    if (h.layout !== editableLayout || h.layout.version !== editableVersion) {
      editableLayout = h.layout;
      editableVersion = h.layout.version;
      editable = h.layout.cols.some((laid) => laid.col.editable && !laid.col.special);
    }
    return editable;
  }

  /** `aria-readonly` for the renderer: cells that cannot be edited, in a grid that can be. */
  function readOnly(source: number, col: Col): boolean {
    const h = host;
    return !!h && gridEditable(h) && !col.special && !canEdit(h, source, col);
  }

  // ---------------------------------------------------------------- big integers in editors

  /** Per data source: the kind of big integers each number field was found to hold. */
  let bigKinds = new Map<string, BigKind>();
  let bigKindsSource: RowSource | null = null;

  function kindOfValue(value: unknown): BigKind {
    if (typeof value === 'bigint') return 'bigint';
    return typeof value === 'string' && toBigInt(value) !== null ? 'string' : null;
  }

  /**
   * What kind of big integers a number column holds in row objects or a plain array: the kind
   * of the cell's own value, else of the first big integer among a bounded sample of rows (the
   * rows around the cell, then the first rows). Typed arrays are described by `storageOf`.
   */
  function bigKind(h: GridHost, col: Col, source: number): BigKind {
    if (col.type !== 'number' || col.editor.kind !== 'number') return null;
    if (ArrayBuffer.isView(h.source.column?.(col.field))) return null;
    const own = kindOfValue(h.source.value(source, col));
    if (own) return own;
    if (bigKindsSource !== h.source) {
      bigKindsSource = h.source;
      bigKinds = new Map();
    }
    let kind = bigKinds.get(col.field);
    if (kind !== undefined) return kind;
    kind = null;
    const count = h.source.rowCount;
    const half = BIG_SAMPLE_ROWS / 2;
    const near = Math.max(0, Math.min(source - half / 2, count - half));
    for (let k = 0; k < BIG_SAMPLE_ROWS && kind === null; k++) {
      const row = k < half ? near + k : k - half;
      if (row >= count) continue;
      kind = kindOfValue(h.source.value(row, col));
    }
    if (bigKinds.size > 200) bigKinds.clear();
    bigKinds.set(col.field, kind);
    return kind;
  }

  // ---------------------------------------------------------------- validation feedback

  function clearInvalid(): void {
    box.classList.remove('invalid');
    message.hidden = true;
    message.textContent = '';
    for (const control of [input, select]) {
      control.removeAttribute('aria-invalid');
      control.removeAttribute('aria-describedby');
    }
  }

  function showInvalid(e: EditState, text: string, raw: Raw): void {
    box.classList.add('invalid');
    message.textContent = text;
    message.hidden = false;
    e.control.setAttribute('aria-invalid', 'true');
    e.control.setAttribute('aria-describedby', message.id);
    if (e.failed !== raw) {
      e.failed = raw;
      announce((host as GridHost).msg('editInvalid', { column: e.col.header, message: text }));
    }
  }

  /** The message hangs below the cell, or above it for the last row, where there is no room below. */
  function placeMessage(h: GridHost, e: EditState): void {
    message.classList.toggle('above', e.row > 0 && e.row >= h.view.rowCount - 1);
  }

  // ---------------------------------------------------------------- opening

  function readRaw(e: EditState): Raw {
    // Richer editors slice: a control with state of its own (the choices of a richSelect).
    if (e.widget && e.widget.raw) return e.widget.raw();
    if (e.control === select) return select.selectedIndex - (selectBlank ? 1 : 0);
    if (e.control === area) return area.value;
    return input.type === 'checkbox' ? input.checked : input.value;
  }

  function setUpSelect(spec: EditorSpec, value: unknown): void {
    let chosen = spec.options.findIndex((option) => sameValue(option.value, value));
    if (chosen < 0 && value !== null && value !== undefined) {
      chosen = spec.options.findIndex((option) => String(option.value) === String(value));
    }
    const hasEmpty = spec.options.some((option) => option.value === null || option.value === '');
    const blank = !hasEmpty && (!spec.required || chosen < 0);
    if (selectSpec !== spec || selectBlank !== blank) {
      const options: HTMLOptionElement[] = [];
      if (blank) options.push(new Option('', ''));
      spec.options.forEach((option, index) =>
        options.push(new Option(option.label, String(index))),
      );
      select.replaceChildren(...options);
      selectSpec = spec;
      selectBlank = blank;
    }
    select.selectedIndex = chosen < 0 ? (blank ? 0 : -1) : chosen + (blank ? 1 : 0);
  }

  function setUpInput(h: GridHost, spec: EditorSpec, value: unknown): void {
    for (const name of ['min', 'max', 'maxlength', 'inputmode']) input.removeAttribute(name);
    input.checked = false;
    if (spec.kind === 'boolean') {
      input.type = 'checkbox';
      input.checked = isTrue(value);
      return;
    }
    if (spec.kind === 'date') {
      input.type = 'date';
      if (spec.min !== null) input.min = toIsoDay(spec.min);
      if (spec.max !== null) input.max = toIsoDay(spec.max);
      input.value = toIsoDay(value);
      return;
    }
    input.type = 'text';
    if (spec.kind === 'number') {
      input.inputMode = 'decimal';
      input.maxLength = MAX_NUMBER_TEXT;
      input.value = formatEditNumber(value, locale(h));
      return;
    }
    input.maxLength = spec.maxLength;
    input.value = editText(value);
  }

  /** A value as the text a text editor starts with. */
  function editText(value: unknown): string {
    return value === null || value === undefined
      ? ''
      : value instanceof Date
        ? value.getTime() === value.getTime()
          ? value.toISOString()
          : ''
        : typeof value === 'object'
          ? ''
          : String(value);
  }

  /** Multi-line editor: the textarea of a `textarea` editor. */
  function setUpArea(spec: EditorSpec, value: unknown): void {
    area.rows = spec.rows;
    area.maxLength = spec.maxLength;
    area.value = editText(value);
    area.scrollTop = 0;
  }

  /**
   * Multi-line editor: the box is taller than its cell. It hangs below the cell, or stands on the
   * cell's bottom edge when there is no room below in the grid.
   */
  function placeBox(h: GridHost, e: EditState): void {
    const multiline = e.control === area;
    box.classList.toggle('multiline', multiline);
    box.classList.remove('up');
    if (!multiline) return;
    const frame = h.element.getBoundingClientRect();
    const rect = box.getBoundingClientRect();
    const cell = e.cell.getBoundingClientRect();
    const over = rect.bottom - frame.bottom;
    // Upward only when that side has the room.
    if (over > 0 && cell.bottom - rect.height >= frame.top) box.classList.add('up');
  }

  /** Replace the value with what was typed on the cell (a printable key, or Backspace for nothing). */
  function seedControl(e: EditState, seed: string): void {
    const spec = e.spec;
    if (e.widget && e.widget.seed(seed)) return;
    if (e.control === select) {
      const lower = seed.toLowerCase();
      const found = seed
        ? spec.options.findIndex((option) => option.label.toLowerCase().startsWith(lower))
        : -1;
      if (found >= 0) select.selectedIndex = found + (selectBlank ? 1 : 0);
      else if (!seed && selectBlank) select.selectedIndex = 0;
    } else if (e.control === area) {
      area.value = seed.slice(0, area.maxLength > 0 ? area.maxLength : undefined);
    } else if (input.type === 'text') {
      input.value = seed.slice(0, input.maxLength > 0 ? input.maxLength : undefined);
    } else if (input.type === 'date' && !seed) {
      input.value = '';
    }
    // A date cannot be started from one character and a checkbox has nothing to type: both keep
    // their value.
  }

  function begin(
    row: unknown,
    colId: unknown,
    mode: 'all' | 'end' | 'replace',
    seed = '',
  ): boolean {
    const h = host;
    if (!h || typeof colId !== 'string' || typeof row !== 'number' || !Number.isInteger(row)) {
      return false;
    }
    const target = () => {
      const laid = h.layout.byId.get(colId);
      if (!laid || row < 0 || row >= h.view.rowCount || h.view.kindAt(row) !== ROW_DATA)
        return null;
      const source = h.view.sourceAt(row);
      if (source < 0 || !h.source.isLoaded(source) || !canEdit(h, source, laid.col)) return null;
      return { laid, source };
    };
    // A cell that cannot be edited leaves an open editor alone.
    if (!target()) return false;
    if (edit && !finish('none')) return false;
    // Committing may have changed the data or the view.
    const found = target();
    if (!found) return false;
    const { laid, source } = found;
    moveToken++;
    // Makes the cell the active one, so the renderer keeps it in the DOM from here on.
    h.setActive(row, colId, false);
    const cell = h.cellElement(row, colId);
    if (!cell) return false;

    const col = laid.col;
    // Batch slice: `h.value` is the staged value while one is pending, else the stored one.
    const value = h.value(source, col);
    // Richer editors slice: the editor of this row (`optionsFrom`); a richer control works on
    // the input, whatever the base kind is.
    const spec = specOf(h, source, col);
    // (Components slice: a registered editor is such a control too.)
    const rich = !!spec.extra && (spec.extra.widget !== null || spec.extra.custom !== null);
    const control: Control =
      spec.kind === 'select' && !rich ? select : spec.kind === 'textarea' && !rich ? area : input;
    if (control === select) setUpSelect(spec, value);
    else if (control === area) setUpArea(spec, value);
    else setUpInput(h, spec, value);
    control.setAttribute('aria-label', col.header || col.id);
    if (spec.required && spec.kind !== 'boolean') {
      control.setAttribute('aria-required', 'true');
    } else {
      control.removeAttribute('aria-required');
    }
    clearInvalid();
    box.replaceChildren(control, message);
    const e: EditState = {
      row,
      source,
      col,
      data: h.source,
      cell,
      control,
      initial: 0,
      failed: undefined,
      wantsFocus: true,
      spec,
      widget: null,
    };
    if (rich) {
      e.widget = openWidget({
        host: h,
        spec,
        col,
        source,
        value,
        box,
        input,
        locale: locale(h),
        commit: () => void finish('cell'),
        typed: mode === 'replace' ? seed : null,
      });
    }
    e.initial = readRaw(e);
    if (mode === 'replace') seedControl(e, seed);
    edit = e;
    cell.appendChild(box);
    h.suspendKeys(true);
    placeBox(h, e);
    placeMessage(h, e);
    control.focus({ preventScroll: true });
    if (control === area || (control === input && input.type === 'text')) {
      if (mode === 'all') control.select();
      else control.setSelectionRange(control.value.length, control.value.length);
    }
    return true;
  }

  // ---------------------------------------------------------------- closing

  function close(): EditState | null {
    const e = edit;
    if (!e || !host) return null;
    edit = null;
    host.suspendKeys(false);
    e.widget?.close();
    box.remove();
    clearInvalid();
    return e;
  }

  /** Discard the editor's value. Focus returns to the cell when the editor had it. */
  function cancel(): void {
    const h = host;
    const focused = hasFocus();
    const e = close();
    if (!h || !e || !focused) return;
    const active = h.active;
    if (active) h.setActive(active.row, active.col.col.id, true);
  }

  /**
   * What committing the editor would change: `null` for nothing, `false` when the value is
   * invalid (the editor then shows why and stays open).
   */
  function resolve(h: GridHost, e: EditState): { value: unknown; old: unknown } | null | false {
    const raw = readRaw(e);
    // A date typed halfway reads as an empty value; committing it would clear the cell.
    if (e.control === input && input.type === 'date' && input.validity.badInput) {
      showInvalid(e, h.msg('editDateIncomplete'), raw);
      return false;
    }
    if (raw === e.initial || !canEdit(h, e.source, e.col)) return null;
    const old = h.value(e.source, e.col);
    const context = {
      locale: locale(h),
      storage: storageOf(h.source.column?.(e.col.field)),
      oldValue: old,
      msg: h.msg,
      big: bigKind(h, e.col, e.source),
    };
    // Richer editors slice: a richer control reads its own state.
    const parsed =
      e.widget && e.widget.parse ? e.widget.parse(context) : parseEdit(e.spec, raw, context);
    if (!parsed.ok) {
      showInvalid(e, parsed.message, raw);
      return false;
    }
    return sameValue(old, parsed.value) ? null : { value: parsed.value, old };
  }

  /** Ask for a change the user made, and write it when the grid is the one that applies edits. */
  function request(
    h: GridHost,
    e: Pick<EditState, 'row' | 'source' | 'col' | 'data'>,
    oldValue: unknown,
    newValue: unknown,
  ): void {
    const detail: AeGridCellEditEventDetail = {
      rowId: h.source.rowId(e.source),
      rowIndex: e.row,
      columnId: e.col.id,
      oldValue,
      newValue,
      source: 'user',
    };
    // Batch slice: the change will be staged, not written.
    if (h.staging) detail.staged = true;
    if (!h.emit('ae-grid-cell-edit', detail, true)) return;
    // A listener may have replaced the data; the source index then means another row.
    if ((props(h).editMode !== 'apply' && !h.staging) || h.source !== e.data) return;
    syncHistory(h);
    const done = write(h, [{ source: e.source, col: e.col, value: newValue }]);
    if (done.length) record(done);
    else if (!sameValue(h.value(e.source, e.col), newValue)) {
      announce(h.msg('editNotChanged', { column: e.col.header }));
    }
  }

  /** The next (or previous) cell the user may edit, in reading order from a cell. */
  function neighbour(h: GridHost, row: number, index: number, dir: 1 | -1) {
    const cols = h.layout.cols.filter((laid) => laid.col.editable && !laid.col.special);
    if (dir < 0) cols.reverse();
    const count = h.view.rowCount;
    for (
      let r = row, n = 0;
      cols.length && r >= 0 && r < count && n <= MAX_ROW_SCAN;
      r += dir, n++
    ) {
      const source = h.view.kindAt(r) === ROW_DATA ? h.view.sourceAt(r) : -1;
      if (source < 0 || !h.source.isLoaded(source)) continue;
      for (const laid of cols) {
        if (r === row && (dir > 0 ? laid.index <= index : laid.index >= index)) continue;
        if (canEdit(h, source, laid.col)) return { row: r, colId: laid.col.id };
      }
    }
    return null;
  }

  /** Move from the active cell after a commit: to a neighbouring row, or on to the next editor. */
  function step(h: GridHost, move: Move, focused: boolean): void {
    const at = h.active;
    if (move === 'none' || !at || at.row < 0) return;
    const colId = at.col.col.id;
    if (move === 'cell') {
      if (focused) h.setActive(at.row, colId, true);
    } else if (move === 'down' || move === 'up') {
      const row = Math.max(0, Math.min(h.view.rowCount - 1, at.row + (move === 'down' ? 1 : -1)));
      h.setActive(row, colId, true);
    } else {
      const next = neighbour(h, at.row, at.col.index, move === 'next' ? 1 : -1);
      if (!next || !begin(next.row, next.colId, 'all')) h.setActive(at.row, colId, true);
    }
  }

  /**
   * The cell a move leads to, named by row id so that it can be found again in other data. Only
   * needed when a listener replaces the data; `step()` does the same on the spot otherwise.
   */
  function destination(h: GridHost, e: EditState, move: Move): Destination {
    const at = (row: number, colId: string, open: boolean): Destination => {
      const source = h.view.kindAt(row) === ROW_DATA ? h.view.sourceAt(row) : -1;
      return { rowId: source >= 0 ? h.source.rowId(source) : null, colId, open };
    };
    if (move === 'down' || move === 'up') {
      const row = Math.max(0, Math.min(h.view.rowCount - 1, e.row + (move === 'down' ? 1 : -1)));
      return at(row, e.col.id, false);
    }
    if (move === 'next' || move === 'prev') {
      const laid = h.layout.byId.get(e.col.id);
      const next = laid ? neighbour(h, e.row, laid.index, move === 'next' ? 1 : -1) : null;
      if (next) return at(next.row, next.colId, true);
    }
    return at(e.row, e.col.id, false);
  }

  /**
   * A listener replaced the data while the commit was reported. Until the grid has updated, the
   * view is a placeholder (and reading `host.active` would clamp the active cell to it), so the
   * move waits for the grid to settle and finds its row by id. It is dropped when the user did
   * something else meanwhile.
   */
  function settle(h: GridHost, to: Destination): void {
    const token = ++moveToken;
    const source = h.source;
    const idle = props(h).whenIdle;
    if (typeof idle !== 'function') return;
    void idle.call(h.element).then(() => {
      if (token !== moveToken || host !== h || edit || h.source !== source) return;
      // Focus is in the grid, or was dropped when the rows were repainted; anywhere else, the
      // user has moved on.
      const focus = document.activeElement;
      if (focus && focus !== document.body && !h.element.matches(':focus-within')) return;
      const index = to.rowId === null ? -1 : h.source.indexOfId(to.rowId);
      const row = index >= 0 ? h.view.viewIndexOf(index) : -1;
      if (row < 0 || !h.layout.byId.has(to.colId)) {
        // The row is no longer shown: the cell the grid made active gets the focus.
        const at = h.active;
        if (at) h.setActive(at.row, at.col.col.id, true);
        return;
      }
      if (!to.open || !begin(row, to.colId, 'all')) h.setActive(row, to.colId, true);
    });
  }

  /**
   * Commit the editor and close it, then move as asked. Returns false, leaving the editor open,
   * when its value is invalid.
   */
  function finish(move: Move): boolean {
    const h = host;
    const e = edit;
    if (!h || !e) return true;
    if (h.source !== e.data) {
      // The data was replaced and nothing was painted since: the edit belongs to the old rows.
      abandon(h, e);
      return true;
    }
    const change = resolve(h, e);
    if (change === false) return false;
    const focused = hasFocus();
    // With 'none' the caller is about to put the focus and the active cell somewhere itself.
    const moves = focused && move !== 'none';
    close();
    // Focus goes back to the cell before anyone is told, so that whatever a listener does to the
    // grid, the grid's own handling of the focused cell applies.
    if (moves) h.setActive(e.row, e.col.id, true);
    const to = moves && change ? destination(h, e, move) : null;
    if (change) request(h, e, change.old, change.value);
    if (h.source !== e.data) {
      if (to) settle(h, to);
      return true;
    }
    step(h, move, focused);
    return true;
  }

  // ---------------------------------------------------------------- writes and history

  function syncHistory(h: GridHost): void {
    if (h.source === historySource) return;
    // New data: positions in the old data mean nothing any more.
    historySource = h.source;
    undoStack = [];
    redoStack = [];
    historyCells = 0;
  }

  /**
   * Write values into the data and tell the grid. Values equal to the current ones are skipped.
   * Returns what changed, with the values as they read back from the data.
   */
  function write(
    h: GridHost,
    items: readonly Item[],
    failed?: (item: Item) => void,
    direct = false,
  ): Change[] {
    // Batch slice: while edits are staged nothing is written; the staged value is what a cell
    // reads as (`h.value`), so the history, undo and redo work on staged values unchanged.
    const staged = direct ? null : h.stageEdits(items);
    if (staged) return staged;
    const done: Change[] = [];
    const touched = new Map<Col, number[]>();
    const source = h.source;
    for (const item of items) {
      const before = source.value(item.source, item.col);
      if (sameValue(before, item.value)) continue;
      if (!source.set || !source.set(item.source, item.col, item.value)) {
        failed?.(item);
        continue;
      }
      done.push({
        source: item.source,
        colId: item.col.id,
        field: item.col.field,
        before,
        after: source.value(item.source, item.col),
      });
      let list = touched.get(item.col);
      if (!list) touched.set(item.col, (list = []));
      list.push(item.source);
    }
    for (const [col, sources] of touched) {
      // What was learnt about the column from a sample of its rows may no longer hold.
      bigKinds.delete(col.field);
      h.cellsChanged(col, sources);
    }
    return done;
  }

  function record(step: Change[], join = false): void {
    // Writes made from an undo or redo event handler belong to that step, not to a new one.
    if (replaying || step.length === 0) return;
    // Fill slice: a write made in slices is one step.
    if (join && openStep && undoStack[undoStack.length - 1] === openStep) {
      for (const change of step) openStep.push(change);
      historyCells += step.length;
      return;
    }
    openStep = step;
    undoStack.push(step);
    redoStack = [];
    historyCells += step.length;
    while (
      undoStack.length > 1 &&
      (undoStack.length > MAX_HISTORY_STEPS || historyCells > MAX_HISTORY_CELLS)
    ) {
      historyCells -= (undoStack.shift() as Change[]).length;
    }
  }

  /** View index per source row; one pass over the view when many are asked for. */
  function viewRows(h: GridHost, sources: readonly number[]): (source: number) => number {
    if (sources.length <= 8) return (source) => h.view.viewIndexOf(source);
    const wanted = new Set(sources);
    const found = new Map<number, number>();
    for (let i = 0, n = h.view.rowCount; i < n && found.size < wanted.size; i++) {
      const source = h.view.sourceAt(i);
      if (wanted.has(source)) found.set(source, i);
    }
    return (source) => found.get(source) ?? -1;
  }

  function replay(kind: 'undo' | 'redo', fromKeyboard: boolean): boolean {
    const h = host;
    if (!h || replaying) return false;
    if (edit && !finish('cell')) return false;
    syncHistory(h);
    const step = (kind === 'undo' ? undoStack : redoStack).pop();
    if (!step) return false;
    if (kind === 'undo') {
      redoStack.push(step);
      historyCells -= step.length;
    } else {
      undoStack.push(step);
      historyCells += step.length;
    }
    // Undo walks the step backwards, so a cell written twice ends on its first value.
    const ordered = kind === 'undo' ? step.slice().reverse() : step;
    const rowOf = viewRows(
      h,
      ordered.map((change) => change.source),
    );
    const items: Item[] = [];
    let done: Change[] = [];
    replaying = true;
    try {
      for (const change of ordered) {
        const col = h.column(change.colId);
        // Server slice: the rows of a server's levels have source indices beyond `rowCount`.
        const space = h.source.indexSpace ?? h.source.rowCount;
        if (!col || col.field !== change.field || change.source >= space) continue;
        const target = kind === 'undo' ? change.before : change.after;
        const current = h.value(change.source, col);
        if (sameValue(current, target)) continue;
        const detail: AeGridCellEditEventDetail = {
          rowId: h.source.rowId(change.source),
          rowIndex: rowOf(change.source),
          columnId: col.id,
          oldValue: current,
          newValue: target,
          source: kind,
        };
        if (!h.emit('ae-grid-cell-edit', detail, true)) continue;
        if (h.source !== historySource) break;
        items.push({ source: change.source, col, value: target });
      }
      if (h.source === historySource) done = write(h, items);
    } finally {
      replaying = false;
    }
    announce(
      h.msg(kind === 'undo' ? 'editUndo' : 'editRedo', {
        cells: h.msg('nCells', { count: done.length }),
      }),
    );
    if (fromKeyboard && ordered.length && h.source === historySource) {
      const first = step[0];
      const row = h.view.viewIndexOf(first.source);
      if (row >= 0 && h.layout.byId.has(first.colId)) h.setActive(row, first.colId, true);
    }
    return true;
  }

  function apply(input: unknown): AeGridApplyEditsResult {
    const result: AeGridApplyEditsResult = { applied: 0, rejected: [] };
    const h = host;
    if (!h) {
      // Before the first render there is no data to write into yet: the call waits for it.
      if (Array.isArray(input)) {
        if (queued.length < MAX_QUEUED_CALLS) queued.push(input.slice(0, MAX_BULK_EDITS));
        else
          warn('applyEdits() was called too often before the grid rendered; the call is ignored');
      }
      return result;
    }
    if (!Array.isArray(input)) {
      if (input !== undefined && input !== null) {
        warn('applyEdits() expects an array of { rowId, columnId, value }');
      }
      return result;
    }
    if (input.length > MAX_BULK_EDITS) {
      warn(
        `applyEdits() received ${input.length} edits; only the first ${MAX_BULK_EDITS} are applied`,
      );
    }
    syncHistory(h);
    const reject = (rowId: unknown, columnId: unknown, reason: AeGridRejectedEdit['reason']) => {
      if (result.rejected.length < MAX_REJECTED) result.rejected.push({ rowId, columnId, reason });
    };
    const storages = new Map<string, Storage>();
    const items: Item[] = [];
    const origin = new Map<Item, { rowId: unknown; columnId: unknown }>();
    const idField = props(h).rowId;
    const count = Math.min(input.length, MAX_BULK_EDITS);
    // The rows of all edits are found together: while the id index of a large source is still
    // being built, that is one pass over its rows instead of one per edit.
    const raws: Array<Record<string, unknown>> = [];
    const rowIds: unknown[] = [];
    for (let i = 0; i < count; i++) {
      const entry = input[i] as unknown;
      const raw = (entry !== null && typeof entry === 'object' ? entry : {}) as Record<
        string,
        unknown
      >;
      raws.push(raw);
      rowIds.push(raw.rowId);
    }
    const sources = indicesOfIds(h.source, rowIds);
    for (let i = 0; i < count; i++) {
      const raw = raws[i];
      const rowId = rowIds[i];
      const columnId = typeof raw.columnId === 'number' ? String(raw.columnId) : raw.columnId;
      const source = sources[i];
      if (source < 0) {
        reject(rowId, columnId, 'unknown-row');
        continue;
      }
      const col = typeof columnId === 'string' ? h.column(columnId) : undefined;
      if (!col || col.special) {
        reject(rowId, columnId, 'unknown-column');
        continue;
      }
      if (col.field === idField) {
        reject(rowId, columnId, 'not-writable');
        continue;
      }
      let storage = storages.get(col.field);
      if (!storage) storages.set(col.field, (storage = storageOf(h.source.column?.(col.field))));
      let stored = toStorable(raw.value, storage, h.msg);
      // Big integers: a column of BigInt values or digit strings keeps its kind and its digits.
      if (stored.ok) stored = toBigKind(stored.value, bigKind(h, col, source), h.msg);
      if (!stored.ok) {
        reject(rowId, columnId, 'invalid-value');
        continue;
      }
      const item = { source, col, value: stored.value };
      items.push(item);
      origin.set(item, { rowId, columnId });
    }
    // Batch slice: `applyEdits()` is the application's own write and is never staged.
    const done = write(
      h,
      items,
      (item) => {
        const from = origin.get(item);
        if (from) reject(from.rowId, from.columnId, 'not-writable');
      },
      true,
    );
    record(done);
    result.applied = done.length;
    return result;
  }

  // ---------------------------------------------------------------- changes without an editor

  /**
   * What a control of this editor would hold for a value: the `raw` that `parseEdit` validates.
   * `undefined` when the editor has no state for it (a checkbox cannot be empty, a select has no
   * such option).
   */
  function rawFor(h: GridHost, spec: EditorSpec, value: unknown, text: string): Raw | undefined {
    const empty = value === null || value === undefined || value === '';
    switch (spec.kind) {
      case 'boolean':
        return empty ? undefined : isTrue(value);
      case 'select': {
        if (empty) return -1;
        const at = spec.options.findIndex(
          (option) =>
            sameValue(option.value, value) ||
            String(option.value) === text ||
            option.label === text,
        );
        return at < 0 ? undefined : at;
      }
      case 'number':
        if (empty) return '';
        if (typeof value === 'number') return formatEditNumber(value, locale(h));
        // Big integers: the digits themselves, not the text they were read from (which may be
        // grouped in another locale's way).
        if (typeof value === 'bigint') return value.toString();
        return typeof value === 'string' && /^[+-]?\d{1,64}$/.test(value) ? value : text;
      case 'date':
        return empty ? '' : toIsoDay(value);
      default:
        return empty ? '' : typeof value === 'string' ? value : text;
    }
  }

  /** Validate a value for a cell the way its editor would. */
  function validated(h: GridHost, source: number, col: Col, value: unknown, text: string): Parsed {
    // Richer editors slice: the row's editor, and the rules of a richer kind.
    const spec = specOf(h, source, col);
    const context = {
      locale: locale(h),
      storage: storageOf(h.source.column?.(col.field)),
      oldValue: h.value(source, col),
      msg: h.msg,
      big: bigKind(h, col, source),
    };
    const rich = validateRich(spec, value, text, context);
    if (rich) return rich;
    const raw = rawFor(h, spec, value, text);
    if (raw === undefined) {
      return {
        ok: false,
        message: h.msg(spec.kind === 'select' ? 'editNotAChoice' : 'editRequired'),
      };
    }
    return parseEdit(spec, raw, context);
  }

  /** Richer editors slice: the editor of a row; `optionsFrom` picks the choices by another field. */
  function specOf(h: GridHost, source: number, col: Col): EditorSpec {
    return rowSpec(col.editor, (field) => h.value(source, fieldCol(field)));
  }

  /** Richer editors slice: Space on a `checkbox` cell toggles it in place, as an edit. */
  function toggle(h: GridHost, active: CellRef): boolean {
    const col = active.col.col;
    const source = h.view.kindAt(active.row) === ROW_DATA ? h.view.sourceAt(active.row) : -1;
    if (source < 0 || !h.source.isLoaded(source) || !canEdit(h, source, col)) return false;
    const old = h.value(source, col);
    const parsed = parseEdit(col.editor, !isTrue(old), {
      locale: locale(h),
      storage: storageOf(h.source.column?.(col.field)),
      oldValue: old,
      msg: h.msg,
    });
    if (!parsed.ok) return true;
    request(h, { row: active.row, source, col, data: h.source }, old, parsed.value);
    return true;
  }

  /** Fill slice: one value against the rules `applyUser` holds it to. */
  function check(entry: UserEdit): UserEditCheck {
    const h = host;
    if (!h || !canEdit(h, entry.source, entry.col)) {
      return { ok: false, reason: 'read-only', message: h ? h.msg('editReadOnly') : '' };
    }
    const parsed = validated(h, entry.source, entry.col, entry.value, entry.text);
    return parsed.ok ? parsed : { ok: false, reason: 'invalid', message: parsed.message };
  }

  function applyUser(
    edits: readonly UserEdit[],
    options?: UserEditOptions,
  ): {
    applied: number;
    rejected: UserEditRejection[];
  } {
    const rejected: UserEditRejection[] = [];
    const h = host;
    if (!h) return { applied: 0, rejected };
    if (edit && !finish('none')) close();
    syncHistory(h);
    const items: Item[] = [];
    const origin = new Map<Item, UserEdit>();
    for (const entry of edits) {
      if (!canEdit(h, entry.source, entry.col)) {
        rejected.push({ edit: entry, reason: 'read-only', message: h.msg('editReadOnly') });
        continue;
      }
      const parsed = validated(h, entry.source, entry.col, entry.value, entry.text);
      if (!parsed.ok) {
        rejected.push({ edit: entry, reason: 'invalid', message: parsed.message });
        continue;
      }
      const item = { source: entry.source, col: entry.col, value: parsed.value };
      items.push(item);
      origin.set(item, entry);
    }
    const done = write(
      h,
      items,
      (item) => {
        const from = origin.get(item);
        if (from) {
          rejected.push({
            edit: from,
            reason: 'read-only',
            message: h.msg('editNotStored'),
          });
        }
      },
      options?.direct === true,
    );
    record(done, options?.join === true);
    return { applied: done.length, rejected };
  }

  /**
   * The cells Delete and a cut act on: every cell of the selected ranges, else the active data
   * cell. Ranges do not need an active cell: they can be set from code before any cell has focus.
   */
  function selectedCells(
    h: GridHost,
    active: CellRef | null,
  ): Array<[row: number, col: Col]> | null {
    const cells: Array<[number, Col]> = [];
    const ranges = props(h).ranges;
    const list = Array.isArray(ranges) ? (ranges as RangeLike[]) : [];
    if (list.length === 0) return active && active.row >= 0 ? [[active.row, active.col.col]] : [];
    const seen = new Set<string>();
    const cols = h.layout.cols;
    for (const range of list) {
      const from = h.layout.byId.get(range.startColumn);
      const to = h.layout.byId.get(range.endColumn);
      if (!from || !to) continue;
      const bottom = Math.min(range.endRow, h.view.rowCount - 1);
      if ((bottom - range.startRow + 1) * (to.index - from.index + 1) > MAX_CLEAR_CELLS)
        return null;
      for (let row = range.startRow; row <= bottom; row++) {
        for (let c = from.index; c <= to.index; c++) {
          const key = list.length > 1 ? `${row}|${c}` : '';
          if (key && seen.has(key)) continue;
          if (key) seen.add(key);
          cells.push([row, cols[c].col]);
          if (cells.length > MAX_CLEAR_CELLS) return null;
        }
      }
    }
    return cells;
  }

  /**
   * Empty the selected cells the user may edit, as edits. Each cell is asked for with
   * `ae-grid-cell-edit` like a committed editor; in `apply` mode the cells that were not refused
   * are written as one undo step. Checkbox cells keep their value: they have no empty state.
   * Null when too many cells are selected.
   */
  function clearSelected(
    h: GridHost,
    active: CellRef | null,
  ): (UserClearResult & { invalid: number }) | null {
    const cells = selectedCells(h, active);
    if (!cells) return null;
    const data = h.source;
    // Batch slice: staged edits are "applied" to the batch in either edit mode.
    const applies = props(h).editMode === 'apply' || h.staging;
    const items: Item[] = [];
    const done = { cleared: 0, requested: 0, readOnly: 0, required: 0, invalid: 0 };
    for (const [row, col] of cells) {
      if (h.source !== data) break;
      const source = h.view.kindAt(row) === ROW_DATA ? h.view.sourceAt(row) : -1;
      if (source < 0 || col.special || !h.source.isLoaded(source)) continue;
      if (!canEdit(h, source, col)) {
        done.readOnly++;
        continue;
      }
      if (col.editor.kind === 'boolean') {
        done.required++;
        continue;
      }
      const old = h.value(source, col);
      const parsed = validated(h, source, col, null, '');
      if (!parsed.ok) {
        done.required++;
        done.invalid++;
        continue;
      }
      if (sameValue(old, parsed.value)) continue;
      const detail: AeGridCellEditEventDetail = {
        rowId: h.source.rowId(source),
        rowIndex: row,
        columnId: col.id,
        oldValue: old,
        newValue: parsed.value,
        source: 'user',
      };
      if (h.staging) detail.staged = true;
      if (!h.emit('ae-grid-cell-edit', detail, true)) continue;
      done.requested++;
      items.push({ source, col, value: parsed.value });
    }
    if (applies && h.source === data && items.length > 0) {
      syncHistory(h);
      const written = write(h, items);
      record(written);
      done.cleared = written.length;
    }
    return done;
  }

  /** Delete: empty the selected cells (see `clearSelected`) and say what happened. */
  function clearCells(h: GridHost, active: CellRef): boolean {
    if (!gridEditable(h)) return false;
    const done = clearSelected(h, active);
    if (!done) {
      announce(h.msg('editTooManyToClear', { max: MAX_CLEAR_CELLS }));
      return true;
    }
    if (props(h).editMode === 'apply' || done.invalid > 0) {
      const cells = h.msg('nCells', { count: done.cleared });
      announce(
        done.invalid > 0
          ? h.msg('editClearedRefused', { cells, count: done.invalid })
          : h.msg('editCleared', { cells }),
      );
    }
    return true;
  }

  /**
   * Cut: the same clearing as Delete, counted for the caller, which announces it. The cells are
   * the ones the copy took, so ranges are emptied whether or not a data cell is active.
   */
  function clearForCut(): UserClearResult | null {
    const h = host;
    if (!h) return null;
    const done = clearSelected(h, h.active);
    if (!done) return null;
    return {
      cleared: done.cleared,
      requested: done.requested,
      readOnly: done.readOnly,
      required: done.required,
    };
  }

  // ---------------------------------------------------------------- input

  function consume(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
  }

  /** Keys typed while the editor has focus. Anything not handled here is the control's own. */
  function onEditorKey(event: KeyboardEvent): void {
    const h = host;
    const e = edit;
    if (!h || !e || event.isComposing || event.keyCode === 229) return;
    const modified = event.ctrlKey || event.metaKey || event.altKey;
    if (event.key === 'Escape') {
      consume(event);
      cancel();
    } else if (event.key === 'Enter' && e.control === area && (event.shiftKey || event.altKey)) {
      // Multi-line editor: Shift+Enter is the textarea's own line break; Alt+Enter has no
      // default action there, so the line break is put in here.
      reveal(h, e);
      if (event.shiftKey && !modified) return;
      consume(event);
      const start = area.selectionStart;
      const end = area.selectionEnd;
      if (area.maxLength < 0 || area.value.length - (end - start) < area.maxLength) {
        area.setRangeText('\n', start, end, 'end');
        edited();
      }
    } else if (event.key === 'Enter' && !modified) {
      consume(event);
      finish(event.shiftKey ? 'up' : 'down');
    } else if (event.key === 'Tab' && !modified) {
      consume(event);
      finish(event.shiftKey ? 'prev' : 'next');
    } else {
      // The row may have been scrolled away; bring it back before the key changes the value.
      reveal(h, e);
    }
  }

  function reveal(h: GridHost, e: EditState): void {
    if (painting) return;
    painting = true;
    try {
      h.setActive(e.row, e.col.id, false);
    } finally {
      painting = false;
    }
  }

  function onFocusOut(event: FocusEvent): void {
    const e = edit;
    // A detached editor is being moved by a paint; `afterPaint` puts it back.
    if (!e || moving || !box.isConnected) return;
    const next = event.relatedTarget;
    if (next instanceof Node && box.contains(next)) return;
    // Still the active element: the window lost focus, not the editor.
    if (hasFocus()) return;
    e.wantsFocus = false;
    if (finish('none')) return;
    // Invalid. Inside the grid the editor takes focus back; elsewhere the user is let go.
    const root = box.getRootNode();
    if (next instanceof Node && root.contains(next)) refocus(e);
  }

  function refocus(e: EditState): void {
    e.wantsFocus = true;
    setTimeout(() => {
      if (edit === e && box.isConnected && !hasFocus()) e.control.focus({ preventScroll: true });
    }, 0);
  }

  function onDoubleClick(event: MouseEvent): void {
    const h = host;
    if (!h || event.button !== 0) return;
    for (const target of event.composedPath()) {
      if (target === h.body) return;
      if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'gridcell') continue;
      const colId = target.getAttribute('data-column-id');
      const row = target.parentElement ? h.viewIndexOf(target.parentElement) : -1;
      if (colId !== null && h.cellElement(row, colId) === target && begin(row, colId, 'all')) {
        event.preventDefault();
      }
      return;
    }
  }

  box.addEventListener('keydown', onEditorKey);
  box.addEventListener('focusout', onFocusOut);
  box.addEventListener('focusin', () => {
    if (edit) edit.wantsFocus = true;
  });
  const edited = () => {
    if (edit) edit.failed = undefined;
    clearInvalid();
  };
  box.addEventListener('input', edited);
  box.addEventListener('change', edited);
  // The editor is opaque to the grid: presses inside it neither move the active cell nor select.
  for (const type of ['pointerdown', 'click', 'dblclick']) {
    box.addEventListener(type, (event) => event.stopPropagation());
  }

  /** End an edit that lost its cell (row filtered out, data or columns replaced). */
  function abandon(h: GridHost, e: EditState): void {
    const focused = e.wantsFocus;
    close();
    announce(h.msg('editAbandoned', { column: e.col.header }));
    const active = h.active;
    if (focused && active) h.setActive(active.row, active.col.col.id, true);
  }

  return {
    name: 'editing',

    connect(h: GridHost): void {
      host = h;
      h.setCellReadOnly(readOnly);
      h.body.addEventListener('dblclick', onDoubleClick);
      // Focus that lands on the cell of an open editor (Tab into the grid) belongs to the editor.
      h.body.addEventListener('focusin', (event) => {
        if (edit && event.target === edit.cell) edit.control.focus({ preventScroll: true });
      });
    },

    keydown(event: KeyboardEvent, active: CellRef | null): boolean {
      const h = host;
      moveToken++;
      if (!h || edit) return false;
      const ctrl = event.ctrlKey || event.metaKey;
      if (ctrl && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'z') return replay(event.shiftKey ? 'redo' : 'undo', true);
        if (key === 'y' && !event.shiftKey) return replay('redo', true);
        return false;
      }
      if (!active || active.row < 0 || event.isComposing) return false;
      // AltGr reports as Ctrl+Alt on some platforms and still types a character.
      if ((ctrl || event.altKey) && !event.getModifierState('AltGraph')) return false;
      const colId = active.col.col.id;
      // Richer editors slice: `kind: 'checkbox'` takes Space before row selection does.
      if (event.key === ' ' && !event.shiftKey && active.col.col.editor.extra?.toggle) {
        return toggle(h, active);
      }
      switch (event.key) {
        case 'Enter': {
          // A cell that shows one link or button gives Enter to it (APG grid: Enter performs the
          // default action of a single widget in a cell); F2 edits such a cell.
          const kind = active.col.col.cell?.kind;
          if ((kind === 'link' || kind === 'button') && !event.shiftKey) return false;
          return !event.shiftKey && begin(active.row, colId, 'all');
        }
        case 'F2':
          return begin(active.row, colId, 'end');
        case 'Backspace':
          return begin(active.row, colId, 'replace', '');
        case 'Delete':
          return !event.shiftKey && clearCells(h, active);
        default:
          // Space belongs to row selection; named keys ("ArrowUp") are longer than one character.
          if (event.key === ' ' || [...event.key].length !== 1) return false;
          return begin(active.row, colId, 'replace', event.key);
      }
    },

    pointerdown(event: PointerEvent, hit: CellRef | null): boolean {
      const h = host;
      const e = edit;
      moveToken++;
      // Presses inside the editor never get here, and a press on a scroll bar is not on a cell.
      // A press on another cell or a header commits first.
      if (!h || !e || !hit) return false;
      const data = h.source;
      const pressed = hit.row >= 0 ? h.view.sourceAt(hit.row) : -1;
      const pressedId = pressed >= 0 ? data.rowId(pressed) : null;
      if (finish('none')) {
        if (h.source === data || hit.row < 0) return false;
        // A listener replaced the data: the row index of this press is stale. The pressed row
        // becomes the active one once the grid has settled.
        event.preventDefault();
        settle(h, { rowId: pressedId, colId: hit.col.col.id, open: false });
        return true;
      }
      // Invalid: the press does nothing, and the editor keeps the focus.
      event.preventDefault();
      refocus(e);
      const root = h.body.getRootNode();
      const swallow = (click: Event) => click.stopPropagation();
      root.addEventListener('click', swallow, { capture: true, once: true });
      // A press that does not end in a click must not swallow a later one.
      window.addEventListener(
        'pointerup',
        () => setTimeout(() => root.removeEventListener('click', swallow, { capture: true }), 0),
        { capture: true, once: true },
      );
      return true;
    },

    afterPaint(): void {
      const h = host;
      if (!h || painting) return;
      if (queued.length > 0) {
        // `applyEdits()` calls made before the first render: the data is there now.
        const calls = queued;
        queued = [];
        for (const edits of calls) apply(edits);
      }
      // Rows painted before the grid became editable (or stopped being) carry stale aria-readonly.
      const now = gridEditable(h);
      if (paintedEditable === null) paintedEditable = now;
      if (now !== paintedEditable) {
        paintedEditable = now;
        painting = true;
        try {
          h.repaint(true);
        } finally {
          painting = false;
        }
      }
      const e = edit;
      if (!e) return;
      const active = h.active;
      let moved = false;
      if (h.source !== e.data) {
        abandon(h, e);
        return;
      }
      if (h.view.sourceAt(e.row) !== e.source) {
        // A new view: the grid keeps the active cell on its row, and the editor goes with it.
        if (!active || active.row < 0 || h.view.sourceAt(active.row) !== e.source) {
          abandon(h, e);
          return;
        }
        e.row = active.row;
        moved = true;
      }
      const laid: LaidCol | undefined = h.layout.byId.get(e.col.id);
      if (!laid || laid.col !== e.col) {
        abandon(h, e);
        return;
      }
      if (!active || active.row !== e.row || active.col.col.id !== e.col.id) {
        // The active cell was moved from code: the editor commits as it does on blur.
        if (!finish('none')) close();
        return;
      }
      const cell = h.cellElement(e.row, e.col.id);
      if (!cell) {
        abandon(h, e);
        return;
      }
      if (cell !== e.cell || box.parentNode !== cell) {
        // The renderer rebound the element the editor was in: move the editor to the cell's
        // current element and give it back its focus and selection.
        const text = e.control === area || (e.control === input && input.type === 'text');
        const typed = e.control === area ? area : input;
        const start = text ? typed.selectionStart : null;
        const end = text ? typed.selectionEnd : null;
        moving = true;
        try {
          cell.appendChild(box);
        } finally {
          moving = false;
        }
        e.cell = cell;
        if (e.wantsFocus) {
          e.control.focus({ preventScroll: true });
          if (start !== null && end !== null) typed.setSelectionRange(start, end);
        }
      }
      if (moved) reveal(h, e);
      placeMessage(h, e);
    },

    disconnect(): void {
      close();
    },

    apply,
    applyUser,
    clearForCut,
    check,
    forget(): void {
      undoStack = [];
      redoStack = [];
      historyCells = 0;
      openStep = null;
    },
    undo: (fromKeyboard) => replay('undo', fromKeyboard),
    redo: (fromKeyboard) => replay('redo', fromKeyboard),
    start: (rowIndex, columnId) => begin(rowIndex, columnId, 'all'),
    stop(discard: boolean): boolean {
      if (!edit) return true;
      if (!discard) return finish('cell');
      cancel();
      return true;
    },
  };
}
