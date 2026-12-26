/**
 * Column menus slice: the floating filter of one column, a compact control inside the column's
 * header cell (so the header stays one ARIA row). It edits the same filter JSON as the filter
 * panel. Filters it cannot express (a set of values, blank checks, ...) are shown as a summary
 * button that opens the panel.
 */
import type { AeGridFilter, AeGridNumberFilter } from '../types.js';
import type { Col } from './contracts.js';
import { defaultMsg, type Msg } from './messages.js';
import { dateInputValue, describeFilter, numberOperand, orderOperands } from './filter-panel.js';
import { h } from './popup.js';

const INPUT_DELAY = 250;
/** Longest text read as a number filter; also keeps the patterns below cheap. */
const MAX_NUMBER_TEXT = 64;
const NUMBER = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?';
const COMPARISON = new RegExp(`^(>=|<=|!=|<>|>|<|=)?\\s*(${NUMBER})$`, 'i');
const RANGE = new RegExp(`^(${NUMBER})\\s*\\.\\.\\s*(${NUMBER})$`, 'i');
const SIGNS: Record<string, AeGridNumberFilter['op']> = {
  '': 'equals',
  '=': 'equals',
  '!=': 'notEquals',
  '<>': 'notEquals',
  '<': 'lt',
  '<=': 'lte',
  '>': 'gt',
  '>=': 'gte',
};
const SIGN_OF: Record<string, string> = {
  equals: '',
  notEquals: '!= ',
  lt: '< ',
  lte: '<= ',
  gt: '> ',
  gte: '>= ',
};

/**
 * Read the number syntax of the filter row: `5`, `= 5`, `!= 5`, `< 5`, `<= 5`, `> 5`, `>= 5` and
 * `1..5` (between, inclusive). Returns null for anything else.
 */
export function parseNumberFilter(text: string): AeGridNumberFilter | null {
  const input = text.trim();
  if (input.length > MAX_NUMBER_TEXT) return null;
  const range = RANGE.exec(input);
  if (range) {
    const a = numberOperand(range[1]);
    const b = numberOperand(range[2]);
    if (a === null || b === null) return null;
    const [low, high] = orderOperands(a, b);
    return { kind: 'number', op: 'between', value: low, valueTo: high };
  }
  const match = COMPARISON.exec(input);
  if (!match) return null;
  const value = numberOperand(match[2]);
  if (value === null) return null;
  return { kind: 'number', op: SIGNS[match[1] ?? ''], value };
}

/** The text `parseNumberFilter` reads back as this filter, or null when there is none. */
export function formatNumberFilter(filter: AeGridFilter): string | null {
  if (filter.kind !== 'number') return null;
  if (filter.op === 'between') return `${filter.value}..${filter.valueTo}`;
  const sign = SIGN_OF[filter.op];
  return sign === undefined ? null : `${sign}${filter.value}`;
}

type Mode = 'text' | 'number' | 'date' | 'boolean' | 'summary' | 'none';

function modeFor(col: Col, filter: AeGridFilter | undefined): Mode {
  if (!col.filterable) return 'none';
  // A filter the grid could not understand is shown in words; the panel replaces or clears it.
  if (filter && filter.kind === 'invalid') return 'summary';
  // Two conditions do not fit one small control: they are shown in words and edited in the panel.
  if (filter && filter.kind === 'compound') return 'summary';
  // Quick slice: so do a condition and a value list at once.
  if (filter && filter.kind === 'combined') return 'summary';
  // Components slice: a custom filter is edited in its panel and shown here in words.
  if (filter && filter.kind === 'custom') return 'summary';
  const unary =
    !!filter && filter.kind !== 'set' && (filter.op === 'blank' || filter.op === 'notBlank');
  switch (col.type) {
    case 'text':
      return !filter || (filter.kind === 'text' && !unary) ? 'text' : 'summary';
    case 'number':
      return !filter || formatNumberFilter(filter) !== null ? 'number' : 'summary';
    case 'date':
      return !filter ||
        (filter.kind === 'date' &&
          !unary &&
          filter.op !== 'between' &&
          dateInputValue(filter.value) !== '')
        ? 'date'
        : 'summary';
    case 'boolean': {
      if (!filter) return 'boolean';
      if (filter.kind !== 'set' || filter.values.length !== 1) return 'summary';
      const value = filter.values[0];
      return value === true || value === false || value === null ? 'boolean' : 'summary';
    }
  }
}

export interface FilterCellCallbacks {
  /** Set the column's filter, or remove it with null. */
  apply(filter: AeGridFilter | null): void;
  /** Open the full filter panel of the column. */
  openPanel(): void;
  /** Return focus to the header cell. */
  leave(): void;
}

export interface FilterCell {
  readonly el: HTMLElement;
  /**
   * Show the column's current filter. A filter the control sent itself changes nothing in it; any
   * other filter replaces what it shows, also while the user is in it.
   */
  sync(filter: AeGridFilter | undefined): void;
  /** Move focus into the control. Returns false when the column has none. */
  focus(): boolean;
  /**
   * Whether the control had focus when it was last seen, and the text typed into it that is not
   * applied yet. Used to carry on in a new control when the header cell is rebuilt.
   */
  interrupted(): FilterCellHandover | null;
  /** Take over from a control that was `interrupted()`. */
  resume(state: FilterCellHandover): void;
}

/** What a focused control hands to the one that replaces it. */
export interface FilterCellHandover {
  /** Text typed but not applied, or null. */
  text: string | null;
  /** The filter the text was typed against, as JSON: typing only carries on over the same filter. */
  against: string;
}

export function createFilterCell(
  col: Col,
  callbacks: FilterCellCallbacks,
  msg: Msg = defaultMsg,
): FilterCell {
  const el = h('div', 'filter-cell', { part: 'filter-cell' });
  const name = msg('filterRowLabel', { column: col.header || col.id });
  let mode: Mode | null = null;
  let control: HTMLInputElement | HTMLSelectElement | HTMLButtonElement | null = null;
  let filter: AeGridFilter | undefined;
  let shown = '';
  let timer = 0;
  /** True while the control has focus; stays true when the cell is removed with focus in it. */
  let hasFocus = false;

  const focused = () =>
    !!control && (el.getRootNode() as Document | ShadowRoot).activeElement === control;

  /** The filter the control describes; null to remove it; undefined when it cannot be read. */
  const read = (): AeGridFilter | null | undefined => {
    if (!control || mode === 'summary' || mode === 'none') return undefined;
    const value = control.value;
    if (value === '') return null;
    switch (mode) {
      case 'text': {
        const previous = filter && filter.kind === 'text' ? filter : undefined;
        const next: AeGridFilter = { kind: 'text', op: previous?.op ?? 'contains', value };
        if (previous?.caseSensitive) next.caseSensitive = true;
        return next;
      }
      case 'number':
        return parseNumberFilter(value) ?? undefined;
      case 'date': {
        const previous = filter && filter.kind === 'date' ? filter : undefined;
        return { kind: 'date', op: previous?.op ?? 'equals', value };
      }
      default:
        return { kind: 'set', values: [value === 'blank' ? null : value === 'true'] };
    }
  };

  const commit = () => {
    clearTimeout(timer);
    timer = 0;
    const next = read();
    if (control && mode === 'number') {
      if (next === undefined) control.setAttribute('aria-invalid', 'true');
      else control.removeAttribute('aria-invalid');
    }
    if (next === undefined) return;
    if (JSON.stringify(next) === JSON.stringify(filter ?? null)) return;
    filter = next ?? undefined;
    shown = control ? control.value : '';
    callbacks.apply(next);
  };

  const build = (next: Mode) => {
    clearTimeout(timer);
    timer = 0;
    mode = next;
    control = null;
    el.replaceChildren();
    if (next === 'none') return;
    const attributes: Record<string, string> = {
      part: next === 'summary' ? 'filter-summary' : 'filter-input',
      tabindex: '-1',
      'aria-label': name,
    };
    if (next === 'summary') {
      const button = h('button', 'filter-input filter-summary', { ...attributes, type: 'button' });
      button.setAttribute('aria-haspopup', 'dialog');
      button.addEventListener('click', () => callbacks.openPanel());
      control = button;
    } else if (next === 'boolean') {
      const select = h('select', 'filter-input', attributes);
      const format = col.format && col.format.kind === 'boolean' ? col.format : null;
      select.append(
        h('option', '', { value: '' }, msg('filterAll')),
        h('option', '', { value: 'true' }, format?.trueText ?? 'true'),
        h('option', '', { value: 'false' }, format?.falseText ?? 'false'),
        h('option', '', { value: 'blank' }, msg('filterBlanks')),
      );
      select.addEventListener('change', commit);
      control = select;
    } else {
      const input = h('input', 'filter-input', {
        ...attributes,
        type: next === 'date' ? 'date' : 'text',
      });
      if (next === 'number') {
        input.maxLength = MAX_NUMBER_TEXT;
        input.inputMode = 'decimal';
        input.title = msg('filterNumberHint');
      }
      input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = window.setTimeout(commit, INPUT_DELAY);
      });
      input.addEventListener('change', commit);
      control = input;
    }
    el.appendChild(control);
  };

  const display = (): string => {
    if (!filter) return '';
    switch (mode) {
      case 'text':
        return filter.kind === 'text' ? (filter.value ?? '') : '';
      case 'number':
        return formatNumberFilter(filter) ?? '';
      case 'date':
        return filter.kind === 'date' ? dateInputValue(filter.value) : '';
      case 'boolean': {
        const value = filter.kind === 'set' ? filter.values[0] : undefined;
        return value === null ? 'blank' : String(value);
      }
      default:
        return describeFilter(filter, msg);
    }
  };

  // The header cell sorts on click and the grid moves the active cell on keys: neither applies
  // to the filter control. A press still reaches the grid, which makes this header the active
  // cell and so keeps it in the DOM while the control has focus.
  for (const type of ['click', 'dblclick']) {
    el.addEventListener(type, (event) => event.stopPropagation());
  }
  el.addEventListener('focusin', () => {
    hasFocus = true;
  });
  el.addEventListener('focusout', (event) => {
    if (event.relatedTarget !== null) {
      hasFocus = false;
      return;
    }
    // Focus going nowhere is either the user leaving the page's focusable content, or the header
    // cell being taken out of the DOM in a repaint. In the second case `interrupted()` is asked
    // within the same task, before this microtask runs.
    queueMicrotask(() => {
      if (!focused()) hasFocus = false;
    });
  });
  el.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (control && mode !== 'summary' && control.value !== shown) {
        // First Escape discards what was typed and not applied.
        clearTimeout(timer);
        control.value = shown;
        control.removeAttribute('aria-invalid');
      }
      callbacks.leave();
    } else if (event.key === 'Enter' && mode !== 'summary' && mode !== 'boolean') {
      event.preventDefault();
      commit();
    } else if (event.key === 'ArrowDown' && event.altKey) {
      event.preventDefault();
      callbacks.openPanel();
    }
  });

  return {
    el,
    sync(next) {
      const wanted = modeFor(col, next);
      const same = JSON.stringify(next ?? null) === JSON.stringify(filter ?? null);
      // A filter this control sent itself comes back equal to what it remembers (`commit` stores
      // it first), so the text being typed is left alone. Anything else is a change from
      // outside (code assigned `filters` or `view`, the panel, the menu): the control shows it,
      // also while it has the focus, and what was typed but not applied goes with it.
      if (wanted === mode && same) return;
      filter = next;
      clearTimeout(timer);
      timer = 0;
      if (wanted !== mode) {
        const hadFocus = focused();
        build(wanted);
        if (hadFocus && control) control.focus({ preventScroll: true });
      }
      if (!control) return;
      shown = display();
      if (mode === 'summary') {
        control.textContent = shown;
        control.title = shown;
        // The name of a control holds the text it shows: the column first, then the filter.
        control.setAttribute(
          'aria-label',
          shown ? msg('filterRowSummaryLabel', { label: name, summary: shown }) : name,
        );
      } else {
        control.value = shown;
        control.removeAttribute('aria-invalid');
      }
    },
    focus() {
      if (!control) return false;
      control.focus({ preventScroll: true });
      if (control instanceof HTMLInputElement && control.type === 'text') control.select();
      return true;
    },
    interrupted() {
      if (!hasFocus || !control) return null;
      const typed = (mode === 'text' || mode === 'number') && control.value !== shown;
      // The control that takes over applies the text; this one is done.
      clearTimeout(timer);
      timer = 0;
      return { text: typed ? control.value : null, against: JSON.stringify(filter ?? null) };
    },
    resume(state) {
      if (!control) return;
      // The filter changed from outside while the header was rebuilt: the typed text belonged
      // to the old one and is dropped, as `sync()` drops it in a control that stays.
      const same = JSON.stringify(filter ?? null) === state.against;
      if (same && state.text !== null && (mode === 'text' || mode === 'number')) {
        control.value = state.text;
        clearTimeout(timer);
        timer = window.setTimeout(commit, INPUT_DELAY);
      }
      control.focus({ preventScroll: true });
    },
  };
}
