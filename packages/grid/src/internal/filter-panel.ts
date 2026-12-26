/**
 * Column menus slice: the filter editor of one column. It reads and writes exactly the public
 * filter JSON (`AeGridFilter`); there is no second model. A column can be filtered by a condition
 * that fits its type (text, number or date) or by a set of its distinct values.
 */
import type { AeGridFilter } from '../types.js';
import { defaultMsg, type MessageKey, type Msg } from './messages.js';
import { createCheckList } from './check-list.js';
import type { CheckItem } from './check-list.js';
import type { Col, DistinctValues } from './contracts.js';
import { toEpoch, toNumber } from './format.js';
import { h } from './popup.js';

/** Most distinct values a set filter lists. */
export const MAX_SET_FILTER_VALUES = 1000;
const INPUT_DELAY = 250;
const MAX_LABEL = 200;

/** An operator, the message that labels it in the panel, and the one that describes it in use. */
type Op = readonly [op: string, label: MessageKey, phrase: MessageKey];

const TEXT_OPS: readonly Op[] = [
  ['contains', 'opContains', 'filterIsContains'],
  ['notContains', 'opNotContains', 'filterIsNotContains'],
  ['equals', 'opEquals', 'filterIsEquals'],
  ['notEquals', 'opNotEquals', 'filterIsNotEquals'],
  ['startsWith', 'opStartsWith', 'filterIsStartsWith'],
  ['endsWith', 'opEndsWith', 'filterIsEndsWith'],
  ['blank', 'opBlank', 'filterIsBlank'],
  ['notBlank', 'opNotBlank', 'filterIsNotBlank'],
];
const NUMBER_OPS: readonly Op[] = [
  ['equals', 'opEquals', 'filterIsNumEquals'],
  ['notEquals', 'opNotEquals', 'filterIsNumNotEquals'],
  ['lt', 'opLt', 'filterIsLt'],
  ['lte', 'opLte', 'filterIsLte'],
  ['gt', 'opGt', 'filterIsGt'],
  ['gte', 'opGte', 'filterIsGte'],
  ['between', 'opBetween', 'filterIsBetween'],
  ['blank', 'opBlank', 'filterIsBlank'],
  ['notBlank', 'opNotBlank', 'filterIsNotBlank'],
];
const DATE_OPS: readonly Op[] = [
  ['equals', 'opOn', 'filterIsOn'],
  ['notEquals', 'opNotOn', 'filterIsNotOn'],
  ['before', 'opBefore', 'filterIsBefore'],
  ['after', 'opAfter', 'filterIsAfter'],
  ['between', 'opBetween', 'filterIsBetween'],
  ['blank', 'opBlank', 'filterIsBlank'],
  ['notBlank', 'opNotBlank', 'filterIsNotBlank'],
];

type ConditionKind = 'text' | 'number' | 'date';

function opsOf(kind: ConditionKind): readonly Op[] {
  return kind === 'text' ? TEXT_OPS : kind === 'number' ? NUMBER_OPS : DATE_OPS;
}

/** The condition kind that fits a column type; null for booleans, which only have values. */
export function conditionKind(col: Col): ConditionKind | null {
  return col.type === 'boolean' ? null : col.type;
}

/** `YYYY-MM-DD` of a date filter value, for a date input. */
export function dateInputValue(value: string | number | undefined): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const at = toEpoch(value);
  return at === at && Math.abs(at) <= 8.64e15 ? new Date(at).toISOString().slice(0, 10) : '';
}

const INTEGER_TEXT = /^[-+]?\d+$/;
/** Longest number text passed on as a filter operand. */
const MAX_OPERAND_TEXT = 48;

/**
 * A number filter operand from what was typed: a number, or the digits of an integer that a
 * double cannot hold (the grid compares those exactly). Null while the text is not a number, so
 * half-typed input is never handed to the grid as a filter.
 */
export function numberOperand(text: string): number | string | null {
  const input = text.trim();
  if (input === '' || input.length > MAX_OPERAND_TEXT) return null;
  const value = Number(input);
  if (value !== value) return null;
  if (INTEGER_TEXT.test(input) && !Number.isSafeInteger(value)) return BigInt(input).toString();
  return value;
}

/** Two `between` operands, the smaller first; integers are compared exactly. */
export function orderOperands(
  a: number | string,
  b: number | string,
): [number | string, number | string] {
  const exact = (value: number | string) =>
    typeof value === 'string' ? BigInt(value) : Number.isInteger(value) ? BigInt(value) : null;
  const x = exact(a);
  const y = exact(b);
  const swap = x !== null && y !== null ? x > y : Number(a) > Number(b);
  return swap ? [b, a] : [a, b];
}

/** A short description of a filter in words, for the header and the filter row. */
export function describeFilter(filter: AeGridFilter, msg: Msg = defaultMsg): string {
  // What the grid keeps for a filter it could not understand; it matches no rows.
  if (filter.kind === 'invalid') return msg('filterIsInvalid');
  if (filter.kind === 'set') return msg('filterIsValues', { count: filter.values.length });
  const op = opsOf(filter.kind).find((entry) => entry[0] === filter.op);
  if (!op) return filter.op;
  // Operands are shown as they are stored, not as formatted numbers.
  return msg(op[2], {
    value: String(filter.value ?? ''),
    valueTo: String('valueTo' in filter ? (filter.valueTo ?? '') : ''),
  });
}

function toBooleanKey(value: unknown): number {
  if (value === true || value === 1 || value === 'true') return 1;
  if (value === false || value === 0 || value === 'false') return 0;
  return NaN;
}

/** The key a set-filter value is compared by; mirrors the pipeline's reading of set filters. */
function setKey(col: Col, value: string | number | boolean | null): string | number | null {
  if (value === null || value === '') return null;
  if (col.type === 'text') return String(value);
  const key =
    col.type === 'boolean'
      ? toBooleanKey(value)
      : col.type === 'date'
        ? toEpoch(value)
        : toNumber(value);
  return key === key ? key + 0 : null;
}

interface ValueItem extends CheckItem {
  key: string | number | null;
  /** What goes into the filter's `values`. */
  value: string | number | boolean | null;
}

export interface FilterPanelOptions {
  col: Col;
  current: AeGridFilter | undefined;
  /** Set the column's filter, or remove it with null. */
  apply(filter: AeGridFilter | null): void;
  distinct(): Promise<DistinctValues | null>;
  /** Formatted text of the column's cell in a source row. */
  labelOf(sourceIndex: number): string;
  locale: string | undefined;
  /** Localisation slice: the grid's messages. */
  msg: Msg;
  close(): void;
  /** The panel changed size. */
  resized(): void;
}

export interface FilterPanel {
  readonly el: HTMLElement;
  focus(): void;
  /** Apply a change that is still waiting for typing to pause. */
  flush(): void;
}

function field(label: string, control: HTMLElement): HTMLElement {
  const wrapper = h('label', 'popup-field');
  wrapper.append(h('span', 'popup-field-label', undefined, label), control);
  return wrapper;
}

export function buildFilterPanel(options: FilterPanelOptions): FilterPanel {
  const { col, msg } = options;
  const kind = conditionKind(col);
  let current = options.current;
  const el = h('div', 'filter-panel', { part: 'filter-panel' });
  el.appendChild(
    h(
      'div',
      'popup-title',
      { part: 'popup-title' },
      msg('filterTitle', { column: col.header || col.id }),
    ),
  );

  let timer = 0;
  let pending: (() => void) | null = null;
  const flush = () => {
    clearTimeout(timer);
    const run = pending;
    pending = null;
    run?.();
  };
  const later = (run: () => void) => {
    clearTimeout(timer);
    pending = run;
    timer = window.setTimeout(flush, INPUT_DELAY);
  };
  const apply = (filter: AeGridFilter | null) => {
    current = filter ?? undefined;
    options.apply(filter);
  };

  // ------------------------------------------------------------ condition
  const condition = h('div', 'filter-condition');
  let resetCondition = () => {};
  if (kind) {
    const ops = opsOf(kind);
    const op = h('select', 'popup-input', { part: 'popup-input' });
    for (const [value, label] of ops) {
      const option = h('option', '', { value }, msg(label));
      op.appendChild(option);
    }
    const inputType = kind === 'text' ? 'text' : kind;
    const attributes: Record<string, string> = { part: 'popup-input', type: inputType };
    if (kind === 'number') attributes.step = 'any';
    const from = h('input', 'popup-input', attributes);
    const to = h('input', 'popup-input', attributes);
    const fromField = field(msg('filterValue'), from);
    const toField = field(msg('filterTo'), to);
    const matchCase = h('input', '', { type: 'checkbox' });
    const caseField = h('label', 'popup-check');
    caseField.append(matchCase, h('span', '', undefined, msg('filterMatchCase')));
    condition.append(field(msg('filterCondition'), op), fromField, toField);
    if (kind === 'text') condition.appendChild(caseField);

    const sync = () => {
      const unary = op.value === 'blank' || op.value === 'notBlank';
      fromField.hidden = unary;
      toField.hidden = op.value !== 'between';
      caseField.hidden = unary;
      fromField.firstElementChild!.textContent = msg(
        op.value === 'between' ? 'filterFrom' : 'filterValue',
      );
    };
    resetCondition = () => {
      const filter = current && current.kind === kind ? current : undefined;
      op.value = filter ? filter.op : ops[0][0];
      const show = (value: string | number | bigint | undefined) =>
        value === undefined
          ? ''
          : kind === 'date'
            ? dateInputValue(value as string | number)
            : String(value);
      from.value = show(filter?.value);
      to.value = show(filter && 'valueTo' in filter ? filter.valueTo : undefined);
      matchCase.checked = !!(filter && filter.kind === 'text' && filter.caseSensitive);
      sync();
    };

    /** The filter the controls describe; null to remove it; undefined while incomplete. */
    const read = (): AeGridFilter | null | undefined => {
      const name = op.value;
      if (name === 'blank' || name === 'notBlank') return { kind, op: name } as AeGridFilter;
      // An empty field removes the filter; text the browser cannot read as a number or a date
      // (a lone minus sign, half a date) is still being typed and changes nothing yet.
      if (from.value === '') return from.validity.badInput ? undefined : null;
      if (kind === 'text') {
        const filter: AeGridFilter = { kind, op: name as 'contains', value: from.value };
        if (matchCase.checked) filter.caseSensitive = true;
        return filter;
      }
      if (kind === 'number') {
        const a = numberOperand(from.value);
        if (a === null) return undefined;
        if (name !== 'between') return { kind, op: name as 'equals', value: a };
        const b = numberOperand(to.value);
        if (b === null) return undefined;
        const [low, high] = orderOperands(a, b);
        return { kind, op: 'between', value: low, valueTo: high };
      }
      if (name !== 'between') return { kind, op: name as 'equals', value: from.value };
      if (to.value === '') return undefined;
      const [a, b] = from.value <= to.value ? [from.value, to.value] : [to.value, from.value];
      return { kind, op: 'between', value: a, valueTo: b };
    };
    const commit = () => {
      const filter = read();
      if (filter !== undefined) apply(filter);
    };
    op.addEventListener('change', () => {
      sync();
      options.resized();
      flush();
      commit();
    });
    for (const input of [from, to]) {
      input.addEventListener('input', () => later(commit));
      input.addEventListener('change', () => {
        flush();
        commit();
      });
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        flush();
        commit();
      });
    }
    matchCase.addEventListener('change', commit);
    resetCondition();
  }

  // ------------------------------------------------------------ values
  const values = h('div', 'filter-values');
  const search = h('input', 'popup-input', {
    part: 'popup-input',
    type: 'search',
    placeholder: msg('filterSearchValues'),
    'aria-label': msg('filterSearchValues'),
  });
  const selectAll = h('input', '', { type: 'checkbox' });
  const selectAllLabel = h('span', '', undefined, msg('filterSelectAll'));
  const selectAllField = h('label', 'popup-check');
  selectAllField.append(selectAll, selectAllLabel);
  const note = h('div', 'popup-note', { part: 'popup-note' }, msg('filterLoadingValues'));
  let all: ValueItem[] = [];
  let visible: ValueItem[] = [];
  /** Values of the current filter that the list does not show (only when the list is cut). */
  let extras: Array<string | number | boolean | null> = [];
  let truncated = false;
  let loaded = false;
  let loading = false;

  const syncSelectAll = () => {
    const checked = visible.filter((item) => item.checked).length;
    selectAll.checked = visible.length > 0 && checked === visible.length;
    selectAll.indeterminate = checked > 0 && checked < visible.length;
    selectAll.disabled = visible.length === 0;
  };
  const commitValues = () => {
    const checked = all.filter((item) => item.checked).map((item) => item.value);
    if (!truncated) {
      // Every value kept is the same as no filter.
      apply(checked.length === all.length ? null : { kind: 'set', values: checked });
      return;
    }
    const list = [...checked, ...extras];
    apply(list.length ? { kind: 'set', values: list } : null);
  };
  const list = createCheckList<ValueItem>(msg('filterValuesLabel'), (items, checked) => {
    for (const item of items) item.checked = checked;
    syncSelectAll();
    commitValues();
  });
  values.append(search, selectAllField, list.el, note);

  const showVisible = () => {
    const needle = search.value.trim().toLowerCase();
    visible = needle ? all.filter((item) => item.label.toLowerCase().includes(needle)) : all;
    selectAllLabel.textContent = msg(needle ? 'filterSelectAllResults' : 'filterSelectAll');
    list.setItems(visible);
    syncSelectAll();
    options.resized();
  };
  const resetChecks = () => {
    const filter = current && current.kind === 'set' ? current : undefined;
    extras = [];
    if (!filter) {
      // An include-only filter cannot say "all but these" for values that are not listed, so a
      // cut list starts empty and keeps exactly what is checked.
      for (const item of all) item.checked = !truncated;
      return;
    }
    const keys = new Set(filter.values.map((value) => setKey(col, value)));
    const listed = new Set(all.map((item) => item.key));
    for (const item of all) item.checked = keys.has(item.key);
    if (truncated) extras = filter.values.filter((value) => !listed.has(setKey(col, value)));
  };
  const load = () => {
    if (loaded || loading) return;
    loading = true;
    values.setAttribute('aria-busy', 'true');
    void options.distinct().then((result) => {
      loading = false;
      values.removeAttribute('aria-busy');
      if (!result) {
        note.textContent = msg('filterValuesGone');
        return;
      }
      loaded = true;
      const format = new Intl.NumberFormat(options.locale);
      const items: ValueItem[] = [];
      for (let i = 0; i < result.values.length; i++) {
        const key = result.values[i];
        const text = col.type === 'text' ? String(key) : options.labelOf(result.first[i]);
        items.push({
          key,
          value: col.type === 'boolean' ? key === 1 : key,
          label: (text || String(key)).slice(0, MAX_LABEL),
          // Server-side rows slice: a negative count is "not known" and shows nothing.
          detail: result.counts[i] >= 0 ? format.format(result.counts[i]) : '',
          checked: false,
        });
      }
      if (col.type === 'text') {
        const collator = new Intl.Collator(options.locale, { numeric: true });
        items.sort((a, b) => collator.compare(a.label, b.label) || (a.label < b.label ? -1 : 1));
      } else {
        items.sort((a, b) => (a.key as number) - (b.key as number));
      }
      if (result.blanks !== 0) {
        items.unshift({
          key: null,
          value: null,
          label: msg('filterBlanks'),
          detail: result.blanks > 0 ? format.format(result.blanks) : '',
          checked: false,
        });
      }
      all = items;
      truncated = result.distinct > result.values.length;
      note.textContent = !truncated
        ? ''
        : Number.isFinite(result.distinct)
          ? msg('filterTooMany', {
              listed: format.format(result.values.length),
              distinct: format.format(result.distinct),
            })
          : // Server-side rows slice: the server sent a part of the values and no total.
            msg('filterTooManyPartial', { listed: format.format(result.values.length) });
      note.hidden = !truncated;
      resetChecks();
      showVisible();
    });
  };
  search.addEventListener('input', showVisible);
  selectAll.addEventListener('change', () => {
    const checked = selectAll.checked;
    for (const item of visible) item.checked = checked;
    list.refresh();
    syncSelectAll();
    commitValues();
  });

  // ------------------------------------------------------------ mode and actions
  const mode = h('select', 'popup-input', { part: 'popup-input' });
  mode.append(
    h('option', '', { value: 'condition' }, msg('filterModeCondition')),
    h('option', '', { value: 'values' }, msg('filterModeValues')),
  );
  const showMode = () => {
    const byValues = !kind || mode.value === 'values';
    condition.hidden = byValues;
    values.hidden = !byValues;
    if (byValues) load();
    options.resized();
  };
  if (kind) {
    mode.value = current && current.kind === 'set' ? 'values' : 'condition';
    mode.addEventListener('change', showMode);
    el.appendChild(field(msg('filterBy'), mode));
  }
  el.append(condition, values);

  const clear = h('button', 'popup-button', { part: 'popup-button', type: 'button' }, msg('clear'));
  const close = h('button', 'popup-button', { part: 'popup-button', type: 'button' }, msg('close'));
  clear.addEventListener('click', () => {
    clearTimeout(timer);
    pending = null;
    apply(null);
    resetCondition();
    search.value = '';
    resetChecks();
    if (loaded) showVisible();
  });
  close.addEventListener('click', () => options.close());
  const actions = h('div', 'popup-actions');
  actions.append(clear, close);
  el.appendChild(actions);
  showMode();

  return {
    el,
    focus: () => (kind ? mode : search).focus({ preventScroll: true }),
    flush,
  };
}
