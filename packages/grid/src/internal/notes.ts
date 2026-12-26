/**
 * Context menu, find and notes slice: notes (comments) on cells.
 *
 * The notes are data the application owns (`grid.notes`). They are indexed by row id once per
 * assignment, so painting a cell looks its note up in two map reads and never walks the list. A
 * cell with a note gets a corner marker and a description for assistive technology through the
 * cell decorator; the note shows in a popover inside the cell on hover and on focus, and is
 * edited in a small popup. See INTERNALS.md, "Context menu, find and notes".
 */
import type { AeGridNote, AeGridNoteChangeEventDetail, AeGridRowId } from '../types.js';
import { announce } from './announce.js';
import { setCellDescription } from './cell-attrs.js';
import type { CellNote, CellRef, Col, GridHost } from './contracts.js';
import { dataRowAt } from './contracts.js';
import type { MenuNotes } from './context-menu.js';
import { h as make, openPopup } from './popup.js';
import type { Popup } from './popup.js';
import { warn } from './warn.js';

/** Notes used from an assigned list. */
export const MAX_NOTES = 100000;
export const MAX_NOTE_TEXT = 2000;
const MAX_NOTE_AUTHOR = 100;
const MAX_NOTE_ID = 200;
/** How long the pointer or focus rests on a cell before its note shows (ms). */
export const NOTE_DELAY = 350;

/** A validated note with its place in the assigned array. */
interface Note {
  rowId: AeGridRowId;
  columnId: string;
  text: string;
  author: string;
  /** Epoch milliseconds, or NaN. */
  time: number;
  /** Index in the assigned array. */
  at: number;
}

interface GridElement extends HTMLElement {
  editMode: 'request' | 'apply';
  stopEditing(cancel?: boolean): boolean;
}

interface Shown {
  el: HTMLElement;
  cell: HTMLElement;
  row: number;
  colId: string;
  top: number;
  x: number;
  /** Asked for (the menu, the method): it stays when the pointer leaves. */
  pinned: boolean;
}

interface Editing {
  popup: Popup;
  cell: HTMLElement;
  row: number;
  colId: string;
  rowId: AeGridRowId;
  previous: string | null;
  area: HTMLTextAreaElement;
  /** How the popup is being closed; null when it closes by itself (focus left, Escape). */
  outcome: 'save' | 'cancel' | 'delete' | null;
}

export interface NotesPart extends MenuNotes {
  /** The `notes` property: the assigned array (the grid's own empty one until then). */
  list: AeGridNote[];
  close(): void;
  connect(host: GridHost): void;
  disconnect(): void;
  keydown(event: KeyboardEvent, active: CellRef | null): boolean;
  afterPaint(): void;
  decorate(cell: HTMLElement, viewIndex: number, sourceIndex: number, col: Col): void;
  /** Notes-in-exports slice: the notes of a data row by column id, or null when it has none. */
  rowNotes(sourceIndex: number): ReadonlyMap<string, CellNote> | null;
}

const topLayer = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

export function notesPart(): NotesPart {
  let host: GridHost | null = null;
  /** The array as assigned; the grid's own until the application assigns one. */
  let input: AeGridNote[] = [];
  let timeFormat: { locale: string | undefined; format: Intl.DateTimeFormat | null } | null = null;
  /** Row id (as text) -> column id -> note. */
  let byRow = new Map<string, Map<string, Note>>();
  let count = 0;
  /** Cells that carry a marker now. */
  const noted = new WeakMap<HTMLElement, { marker: HTMLElement; text: string }>();
  let shown: Shown | null = null;
  let timer = 0;
  let editing: Editing | null = null;
  let listening = false;

  const grid = () => (host as GridHost).element as GridElement;
  const isRtl = () => getComputedStyle((host as GridHost).element).direction === 'rtl';

  // ---------------------------------------------------------------- the data

  /** Read the assigned array once: one pass that stops at the cap. */
  function rebuild(): void {
    byRow = new Map();
    count = 0;
    const list = input;
    let skipped = 0;
    // Bounded whatever is assigned: entries beyond the cap are not looked at.
    const length = Math.min(list.length, MAX_NOTES);
    if (list.length > MAX_NOTES) warn(`notes: only the first ${MAX_NOTES} notes are used`);
    for (let at = 0; at < length; at++) {
      const raw: unknown = list[at];
      if (raw === null || typeof raw !== 'object') {
        skipped++;
        continue;
      }
      const entry = raw as Record<string, unknown>;
      const rowId = entry.rowId;
      const columnId = entry.columnId;
      const text = entry.text;
      if (
        (typeof rowId !== 'string' && !(typeof rowId === 'number' && Number.isFinite(rowId))) ||
        typeof columnId !== 'string' ||
        columnId.length > MAX_NOTE_ID ||
        typeof text !== 'string' ||
        text === '' ||
        String(rowId).length > MAX_NOTE_ID
      ) {
        skipped++;
        continue;
      }
      const time =
        typeof entry.time === 'number'
          ? entry.time
          : typeof entry.time === 'string' && entry.time.length <= 64
            ? Date.parse(entry.time)
            : NaN;
      const note: Note = {
        rowId,
        columnId,
        text: text.slice(0, MAX_NOTE_TEXT),
        author: typeof entry.author === 'string' ? entry.author.slice(0, MAX_NOTE_AUTHOR) : '',
        time: Number.isFinite(time) && Math.abs(time) <= 8.64e15 ? time : NaN,
        at,
      };
      const key = String(rowId);
      let row = byRow.get(key);
      if (!row) byRow.set(key, (row = new Map()));
      // A later note for the same cell replaces an earlier one.
      if (!row.has(columnId)) count++;
      row.set(columnId, note);
    }
    if (skipped > 0) {
      warn('notes: entries without a rowId, a columnId and a text were ignored');
    }
  }

  function noteOf(sourceIndex: number, columnId: string): Note | null {
    const h = host;
    if (!h || count === 0 || sourceIndex < 0) return null;
    // Notes belong to rows of the data by id: the rows of a pivot have none, and a row that is
    // not loaded has no id yet.
    if (h.source.derived || !h.source.isLoaded(sourceIndex)) return null;
    return byRow.get(String(h.source.rowId(sourceIndex)))?.get(columnId) ?? null;
  }

  /** Who wrote a note and when, as one line; '' when neither is known. */
  function metaOf(note: Note): string {
    const h = host as GridHost;
    let time = '';
    if (note.time === note.time) {
      // One formatter per locale: this runs for every painted cell that has a dated note.
      if (!timeFormat || timeFormat.locale !== h.locale) {
        let format: Intl.DateTimeFormat | null = null;
        try {
          format = new Intl.DateTimeFormat(h.locale, { dateStyle: 'medium', timeStyle: 'short' });
        } catch {
          // An unknown locale: the ISO form below.
        }
        timeFormat = { locale: h.locale, format };
      }
      time = timeFormat.format
        ? timeFormat.format.format(note.time)
        : new Date(note.time).toISOString();
    }
    if (note.author && time) return h.msg('noteBy', { author: note.author, time });
    return note.author || time;
  }

  // ---------------------------------------------------------------- cells

  function decorate(cell: HTMLElement, _viewIndex: number, sourceIndex: number, col: Col): void {
    const state = noted.get(cell);
    // Most grids have no notes and most cells never had one: two checks.
    if (count === 0 && !state) return;
    const h = host;
    const note = h && !col.special ? noteOf(sourceIndex, col.id) : null;
    if (!note || !h) {
      if (state) {
        state.marker.remove();
        cell.removeAttribute('data-note');
        setCellDescription(cell, 'note', null);
        noted.delete(cell);
      }
      return;
    }
    const meta = metaOf(note);
    const text = h.msg('noteDescription', { text: meta ? `${note.text} (${meta})` : note.text });
    if (state && state.text === text && state.marker.parentNode === cell) return;
    const marker =
      state?.marker ?? make('span', 'note-marker', { part: 'note-marker', 'aria-hidden': 'true' });
    if (marker.parentNode !== cell) cell.appendChild(marker);
    cell.setAttribute('data-note', '');
    // The note is the cell's description: it is read after the cell's own text.
    setCellDescription(cell, 'note', text);
    noted.set(cell, { marker, text });
  }

  /** The data cell at a view row and column, with what identifies it; null for other rows. */
  function target(
    row: unknown,
    columnId: unknown,
  ): { row: number; col: Col; source: number; rowId: AeGridRowId } | null {
    const h = host;
    if (!h || typeof row !== 'number' || !Number.isInteger(row) || typeof columnId !== 'string') {
      return null;
    }
    const laid = h.layout.byId.get(columnId);
    const source = dataRowAt(h, row);
    if (!laid || laid.col.special || source < 0) return null;
    return { row, col: laid.col, source, rowId: h.source.rowId(source) };
  }

  /** The body cell an event came from, when it is a data cell. */
  function cellOf(event: Event): { cell: HTMLElement; row: number; colId: string } | null {
    const h = host;
    const start = event.target;
    if (!h || !(start instanceof Element)) return null;
    const cell = start.closest<HTMLElement>('[role="gridcell"]');
    if (!cell || !h.body.contains(cell)) return null;
    const colId = cell.getAttribute('data-column-id');
    const row = Number(cell.parentElement?.getAttribute('aria-rowindex')) - h.rowIndexBase;
    if (colId === null || !(row >= 0) || h.cellElement(row, colId) !== cell) return null;
    return { cell, row, colId };
  }

  // ---------------------------------------------------------------- the popover

  function hide(): void {
    clearTimeout(timer);
    timer = 0;
    if (!shown) return;
    shown.el.remove();
    shown = null;
  }

  /** Beside the cell, towards the inline end; the other side, or below, when that does not fit. */
  function place(el: HTMLElement, cell: HTMLElement): void {
    const rect = cell.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const view = document.documentElement;
    const gap = 6;
    const margin = 4;
    const rtl = isRtl();
    const after = rect.right + gap;
    const before = rect.left - gap - box.width;
    const fits = (left: number) => left >= margin && left + box.width <= view.clientWidth - margin;
    let left = rtl ? before : after;
    if (!fits(left)) left = rtl ? after : before;
    let top = Math.max(margin, Math.min(rect.top, view.clientHeight - margin - box.height));
    if (!fits(left)) {
      left = Math.max(margin, Math.min(rect.left, view.clientWidth - margin - box.width));
      top =
        rect.bottom + gap + box.height <= view.clientHeight - margin
          ? rect.bottom + gap
          : Math.max(margin, rect.top - gap - box.height);
    }
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function showAt(cell: HTMLElement, row: number, colId: string, pinned: boolean): boolean {
    const h = host;
    hide();
    if (!h || editing || !cell.isConnected || h.cellElement(row, colId) !== cell) return false;
    const note = noteOf(h.view.sourceAt(row), colId);
    if (!note) return false;
    // The cell already carries the note as its description, so the popover is the visual form
    // only: hidden from assistive technology, or the note would be read twice (and would become
    // part of the cell's name, which comes from its content).
    const el = make('div', 'note', { part: 'note', role: 'tooltip', 'aria-hidden': 'true' });
    if (isRtl()) el.dir = 'rtl';
    const meta = metaOf(note);
    if (meta) el.appendChild(make('div', 'note-meta', { part: 'note-meta' }, meta));
    el.appendChild(make('div', 'note-text', { part: 'note-text' }, note.text));
    if (topLayer) el.setAttribute('popover', 'manual');
    // Inside the cell it belongs to: the grid role may only own rows, and a pointer that moves
    // from the cell onto the note is still inside the cell.
    cell.appendChild(el);
    if (topLayer) {
      try {
        (el as HTMLElement & { showPopover(): void }).showPopover();
      } catch {
        // Not connected any more: nothing to show.
      }
    }
    place(el, cell);
    shown = { el, cell, row, colId, top: h.virtualTop, x: h.scrollX, pinned };
    return true;
  }

  function schedule(at: { cell: HTMLElement; row: number; colId: string }): void {
    if (shown && shown.cell === at.cell) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = 0;
      showAt(at.cell, at.row, at.colId, false);
    }, NOTE_DELAY);
  }

  const hasNoteAt = (at: { row: number; colId: string }) =>
    !!host && noteOf(host.view.sourceAt(at.row), at.colId) !== null;

  const onPointerOver = (event: PointerEvent): void => {
    if (count === 0 || event.pointerType === 'touch') return;
    const at = cellOf(event);
    if (at && hasNoteAt(at)) schedule(at);
  };

  const onPointerOut = (event: PointerEvent): void => {
    if (count === 0 && !shown) return;
    const cell = shown
      ? shown.cell
      : (event.target as Element | null)?.closest?.('[role="gridcell"]');
    const next = event.relatedTarget;
    if (cell && next instanceof Node && cell.contains(next)) return;
    // A note that was asked for, or whose cell has focus, stays.
    if (shown && (shown.pinned || shown.cell.matches(':focus'))) return;
    hide();
  };

  const onFocusIn = (event: FocusEvent): void => {
    if (count === 0 && !shown) return;
    const at = cellOf(event);
    if (at && event.target === at.cell && hasNoteAt(at)) {
      if (!(shown && shown.cell === at.cell)) schedule(at);
    } else if (!(shown && event.target instanceof Node && shown.cell.contains(event.target))) {
      hide();
    }
  };

  const onFocusOut = (event: FocusEvent): void => {
    if (!shown && timer === 0) return;
    const next = event.relatedTarget;
    if (shown && next instanceof Node && shown.cell.contains(next)) return;
    hide();
  };

  const onPointerDown = (event: PointerEvent): void => {
    // A press anywhere but on the note itself dismisses it.
    if (shown && !event.composedPath().includes(shown.el)) hide();
  };

  /** Listeners on `window` exist only while a popover shows or is about to. */
  function listen(on: boolean): void {
    if (on === listening) return;
    listening = on;
    if (on) window.addEventListener('pointerdown', onPointerDown, true);
    else window.removeEventListener('pointerdown', onPointerDown, true);
  }

  // ---------------------------------------------------------------- changes

  /** Ask for a change and, when the grid applies edits, make it in the assigned array. */
  function change(rowId: AeGridRowId, columnId: string, row: number, text: string | null): boolean {
    const h = host;
    if (!h) return false;
    const existing = byRow.get(String(rowId))?.get(columnId) ?? null;
    const next = text === null ? null : text.slice(0, MAX_NOTE_TEXT);
    const previous = existing ? existing.text : null;
    if (next === previous || (next === null && !existing)) return false;
    const detail: AeGridNoteChangeEventDetail = {
      rowId,
      columnId,
      rowIndex: row,
      text: next,
      previous,
    };
    if (!h.emit('ae-grid-note-change', detail, true)) return false;
    // The application owns the notes: the grid changes them only when it is the one that applies
    // edits, as with cell values.
    if (grid().editMode !== 'apply') return true;
    const list = input;
    if (!existing && list.length >= MAX_NOTES) {
      warn(`notes: the list is full (${MAX_NOTES}); the new note was not added`);
      return false;
    }
    try {
      if (existing && next === null) list.splice(existing.at, 1);
      else if (existing) list[existing.at] = { ...list[existing.at], text: next as string };
      else list.push({ rowId, columnId, text: next as string });
    } catch {
      // A frozen array: the grid keeps a changed copy instead.
      const copy = list.slice();
      if (existing && next === null) copy.splice(existing.at, 1);
      else if (existing) copy[existing.at] = { ...copy[existing.at], text: next as string };
      else copy.push({ rowId, columnId, text: next as string });
      input = copy;
    }
    rebuild();
    h.repaint(true);
    announce(h.msg(next === null ? 'noteDeleted' : 'noteSaved'));
    return true;
  }

  // ---------------------------------------------------------------- the editor

  function closeEditor(outcome: Editing['outcome'], restoreFocus: boolean): void {
    if (!editing) return;
    editing.outcome = outcome;
    editing.popup.close(restoreFocus);
  }

  function edit(rowIndex: unknown, columnId: unknown): boolean {
    const h = host;
    const at = target(rowIndex, columnId);
    if (!h || !at) return false;
    // An open cell editor commits first; one with an invalid value stays, and nothing opens.
    if (!grid().stopEditing()) return false;
    closeEditor('cancel', false);
    hide();
    // Active, so the cell stays rendered while its popup is open.
    h.setActive(at.row, at.col.id, false);
    const cell = h.cellElement(at.row, at.col.id);
    if (!cell) return false;
    const existing = noteOf(at.source, at.col.id);
    const msg = h.msg;
    const content = make('div', 'note-editor');
    const area = make('textarea', 'popup-input note-input', {
      part: 'popup-input note-input',
      'aria-label': msg('noteText'),
      maxlength: String(MAX_NOTE_TEXT),
      rows: '4',
    });
    area.value = existing ? existing.text : '';
    const actions = make('div', 'popup-actions');
    const button = (label: string, outcome: Editing['outcome']) => {
      const control = make(
        'button',
        'popup-button',
        { part: 'popup-button', type: 'button' },
        label,
      );
      control.addEventListener('click', () => closeEditor(outcome, true));
      return control;
    };
    if (existing) actions.appendChild(button(msg('noteDelete'), 'delete'));
    actions.append(button(msg('noteCancel'), 'cancel'), button(msg('noteSave'), 'save'));
    content.append(area, actions);
    content.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        closeEditor('save', true);
      }
    });
    const state: Editing = {
      cell,
      row: at.row,
      colId: at.col.id,
      rowId: at.rowId,
      previous: existing ? existing.text : null,
      area,
      outcome: null,
      popup: openPopup({
        hostCell: cell,
        anchor: () => (cell.isConnected ? cell.getBoundingClientRect() : null),
        role: 'dialog',
        label: msg('noteEditorLabel', { column: at.col.header || at.col.id }),
        part: 'note-editor',
        content,
        rtl: isRtl(),
        onClose: (restoreFocus) => {
          if (editing === state) editing = null;
          // Escape and Cancel discard; Save, and leaving the editor, keep what was typed.
          const escaped = state.outcome === null && restoreFocus;
          const outcome = state.outcome ?? (escaped ? 'cancel' : 'save');
          if (host !== h) return;
          if (restoreFocus) {
            const active = h.active;
            if (active) h.setActive(active.row, active.col.col.id, true, false);
          }
          if (outcome === 'cancel') return;
          const text = outcome === 'delete' ? '' : area.value.trim();
          const row = h.view.viewIndexOf(h.source.indexOfId(state.rowId));
          change(state.rowId, state.colId, row, text === '' ? null : text);
        },
      }),
    };
    editing = state;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    return true;
  }

  return {
    get list() {
      return input;
    },
    set list(value: AeGridNote[]) {
      if (Array.isArray(value)) {
        input = value;
      } else {
        if (value !== null && value !== undefined) {
          warn('notes must be an array of { rowId, columnId, text } and was ignored');
        }
        input = [];
      }
      rebuild();
      hide();
      host?.repaint(true);
    },

    has: (sourceIndex, columnId) => noteOf(sourceIndex, columnId) !== null,

    show(rowIndex, columnId) {
      const h = host;
      const at = target(rowIndex, columnId);
      if (!h || !at || !noteOf(at.source, at.col.id)) return false;
      const active = h.active;
      // Scroll the cell into view; focus stays where it is.
      if (!active || active.row !== at.row || active.col.col.id !== at.col.id) {
        h.setActive(at.row, at.col.id, false);
      }
      const cell = h.cellElement(at.row, at.col.id);
      if (!cell || !showAt(cell, at.row, at.col.id, true)) return false;
      listen(true);
      return true;
    },

    edit,

    remove(rowIndex, columnId) {
      const at = target(rowIndex, columnId);
      if (!at || !noteOf(at.source, at.col.id)) return false;
      hide();
      return change(at.rowId, at.col.id, at.row, null);
    },

    close() {
      hide();
      const h = host;
      if (editing && h) {
        const root = h.overlay.getRootNode() as ShadowRoot;
        closeEditor('cancel', editing.popup.el.contains(root.activeElement));
      }
    },

    connect(next) {
      host = next;
      next.body.addEventListener('pointerover', onPointerOver);
      next.body.addEventListener('pointerout', onPointerOut);
      next.body.addEventListener('focusin', onFocusIn);
      next.body.addEventListener('focusout', onFocusOut);
    },

    disconnect() {
      // The listeners on the grid's own elements stay; what shows is closed without saving.
      hide();
      listen(false);
      closeEditor('cancel', false);
    },

    keydown(event, active) {
      const modified = event.ctrlKey || event.metaKey || event.altKey;
      if (event.key === 'Escape' && shown && !modified && !event.shiftKey) {
        // Escape dismisses the note and nothing else.
        hide();
        return true;
      }
      if (event.key === 'F2' && event.shiftKey && !modified && active) {
        // The key is the note's on every cell that can have one, also when nothing opens
        // (a cell editor with an invalid value stays).
        if (!target(active.row, active.col.col.id)) return false;
        edit(active.row, active.col.col.id);
        return true;
      }
      return false;
    },

    afterPaint() {
      const h = host;
      if (!h) return;
      listen(shown !== null || timer !== 0);
      if (
        shown &&
        (h.virtualTop !== shown.top ||
          h.scrollX !== shown.x ||
          !shown.el.isConnected ||
          h.cellElement(shown.row, shown.colId) !== shown.cell ||
          !noteOf(h.view.sourceAt(shown.row), shown.colId))
      ) {
        hide();
      }
      if (editing) {
        if (
          editing.popup.el.isConnected &&
          h.cellElement(editing.row, editing.colId) === editing.cell
        ) {
          editing.popup.reposition();
        } else {
          // The cell went away under the editor (new rows, a hidden column): nothing is saved.
          closeEditor('cancel', false);
        }
      }
    },

    decorate,
    rowNotes(sourceIndex) {
      const h = host;
      if (!h || count === 0 || sourceIndex < 0) return null;
      if (h.source.derived || !h.source.isLoaded(sourceIndex)) return null;
      return byRow.get(String(h.source.rowId(sourceIndex))) ?? null;
    },
  };
}
