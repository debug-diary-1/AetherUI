/**
 * Column menus slice: the filter editor of one column. It reads and writes exactly the public
 * filter JSON (`AeGridFilter`); there is no second model. A column can be filtered by a condition
 * that fits its type (text, number or date) or by a set of its distinct values.
 */
import { builtInFilter } from './custom-filter.js';
import type {
  AeGridCompoundFilter,
  AeGridCondition,
  AeGridFilter,
  AeGridSetFilter,
} from '../types.js';
import { defaultMsg, type MessageKey, type Msg } from './messages.js';
import { createCheckList } from './check-list.js';
import type { CheckItem } from './check-list.js';
import type { Col, DistinctOptions, DistinctValues } from './contracts.js';
import { toEpoch, toNumber } from './format.js';
import { h } from './popup.js';

/** Most distinct values a set filter lists. */
export const MAX_SET_FILTER_VALUES = 1000;
const INPUT_DELAY = 250;
/** Pause in typing before a search over all values of a cut list is sent. */
const SEARCH_DELAY = 200;
const MAX_LABEL = 200;
/** Numbers the radio groups of the panels, so each has its own name. */
let joinCount = 0;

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
  ['top', 'opTop', 'filterIsTop'],
  ['bottom', 'opBottom', 'filterIsBottom'],
];
/** Operators that take a count of rows and stand alone (no second condition beside them). */
const isRankOp = (op: string): boolean => op === 'top' || op === 'bottom';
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

/** Quick slice: the two parts a column filter can have at once. */
type ConditionPart = AeGridCondition | AeGridCompoundFilter;

/** Quick slice: the condition part and the value-list part of a filter; either may be absent. */
export function filterParts(filter: AeGridFilter | undefined): {
  condition: ConditionPart | undefined;
  set: AeGridSetFilter | undefined;
} {
  // The parts of a custom filter are those of the built-in filter it stands for.
  const own = builtInFilter(filter);
  if (!own || own.kind === 'invalid') return { condition: undefined, set: undefined };
  if (own.kind === 'combined') return { condition: own.condition, set: own.set };
  if (own.kind === 'set') return { condition: undefined, set: own };
  return { condition: own, set: undefined };
}

/** Quick slice: one filter from the two parts; null when there is neither. */
export function joinParts(
  condition: ConditionPart | null | undefined,
  set: AeGridSetFilter | null | undefined,
): AeGridFilter | null {
  if (condition && set) return { kind: 'combined', condition, set };
  return condition ?? set ?? null;
}

/** A short description of a filter in words, for the header and the filter row. */
export function describeFilter(filter: AeGridFilter, msg: Msg = defaultMsg): string {
  // What the grid keeps for a filter it could not understand; it matches no rows.
  if (filter.kind === 'invalid') return msg('filterIsInvalid');
  // Components slice: a custom filter is described by the built-in filter it stands for.
  if (filter.kind === 'custom') return describeFilter(filter.filter, msg);
  if (filter.kind === 'set') return msg('filterIsValues', { count: filter.values.length });
  // Quick slice: both parts, in the order the panel shows them.
  if (filter.kind === 'combined') {
    return (
      describeFilter(filter.condition, msg) + msg('filterJoinAnd') + describeFilter(filter.set, msg)
    );
  }
  if (filter.kind === 'compound') {
    return filter.conditions
      .map((part) => describeFilter(part, msg))
      .join(msg(filter.join === 'and' ? 'filterJoinAnd' : 'filterJoinOr'));
  }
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
  /** Localisation slice: the grid's messages. */
  msg: Msg;
  current: AeGridFilter | undefined;
  /** Set the column's filter, or remove it with null. */
  apply(filter: AeGridFilter | null): void;
  /**
   * The column's values with their row counts: the most frequent ones (and those in `keep`), or
   * with `search` the ones containing that text, looked for among all values.
   */
  distinct(request?: DistinctOptions): Promise<DistinctValues | null>;
  /** Formatted text of the column's cell in a source row. */
  labelOf(sourceIndex: number): string;
  locale: string | undefined;
  close(): void;
  /** The panel changed size. */
  resized(): void;
  /**
   * Components slice: asked first. A panel drawn by the component the column names
   * (`column.filterPanel`), or null for the built-in one.
   */
  custom?(options: FilterPanelOptions): FilterPanel | null;
}

export interface FilterPanel {
  readonly el: HTMLElement;
  focus(): void;
  /** Apply a change that is still waiting for typing to pause. */
  flush(): void;
  /** Components slice: the panel is taken away for good (a component is destroyed). */
  release?(): void;
  /** Components slice: true while the panel keeps itself up to date with the grid's filters. */
  live?(): boolean;
}

function field(label: string, control: HTMLElement): HTMLElement {
  const wrapper = h('label', 'popup-field');
  wrapper.append(h('span', 'popup-field-label', undefined, label), control);
  return wrapper;
}

export function buildFilterPanel(options: FilterPanelOptions): FilterPanel {
  const { col, msg } = options;
  // Components slice: the column's registered panel; and of a custom filter the built-in panel
  // shows the filter it stands for.
  const custom = options.custom?.(options);
  if (custom) return custom;
  const kind = conditionKind(col);
  let current = builtInFilter(options.current);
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
    current = builtInFilter(filter ?? undefined);
    options.apply(filter);
    syncParts();
    freshenValues();
  };
  // Quick slice: with "Condition and values" each part of the panel writes its own half of the
  // filter and keeps the other; with one of the two modes a part writes the whole filter.
  let syncParts = () => {};
  let both = () => false;
  /** The value list beside a condition holds the values the condition keeps: load it again. */
  let freshenValues = () => {};
  const applyCondition = (part: ConditionPart | null) => {
    apply(both() ? joinParts(part, filterParts(current).set) : part);
  };
  /** The condition that narrows the value list: only while both parts are on display. */
  const ownCondition = () => (both() ? (filterParts(current).condition ?? undefined) : undefined);
  const ownKey = () =>
    JSON.stringify(ownCondition() ?? null, (_key, value: unknown) =>
      typeof value === 'bigint' ? `${value}n` : value,
    );
  const applyValues = (part: AeGridSetFilter | null) => {
    apply(both() ? joinParts(filterParts(current).condition, part) : part);
  };

  // ------------------------------------------------------------ condition
  const condition = h('div', 'filter-condition');
  let resetCondition = () => {};
  if (kind) {
    const ops = opsOf(kind);
    /** The filter both rows describe; null to remove it; undefined while incomplete. */
    let readAll: () => AeGridFilter | null | undefined = () => undefined;
    const commit = () => {
      const filter = readAll();
      if (filter !== undefined) applyCondition(filter as ConditionPart | null);
    };
    /**
     * One condition: operator, operand(s) and, for text, "Match case". The second row starts
     * with "No second condition" and only then shows nothing else.
     */
    const conditionRow = (second: boolean) => {
      const row = h('div', 'filter-condition-row');
      const op = h('select', 'popup-input', { part: 'popup-input' });
      if (second) op.appendChild(h('option', '', { value: '' }, msg('filterNoSecond')));
      for (const [value, label] of ops) {
        // The N largest values is a statement about the column: never a second condition.
        if (second && isRankOp(value)) continue;
        op.appendChild(h('option', '', { value }, msg(label)));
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
      const fields = kind === 'text' ? [fromField, toField, caseField] : [fromField, toField];
      row.appendChild(field(msg(second ? 'filterSecondCondition' : 'filterCondition'), op));
      if (!second) row.append(...fields);

      const sync = () => {
        // The second row has its fields only while it has a condition.
        if (second) {
          if (op.value === '') for (const el of fields) el.remove();
          else if (!fromField.isConnected) row.append(...fields);
        }
        const unary = op.value === '' || op.value === 'blank' || op.value === 'notBlank';
        fromField.hidden = unary;
        toField.hidden = op.value !== 'between';
        caseField.hidden = unary;
        fromField.firstElementChild!.textContent = msg(
          op.value === 'between' ? 'filterFrom' : 'filterValue',
        );
      };
      const reset = (filter: AeGridCondition | undefined) => {
        op.value = filter ? filter.op : second ? '' : ops[0][0];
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
      /** The condition the controls describe; null for none; undefined while incomplete. */
      const read = (): AeGridCondition | null | undefined => {
        const name = op.value;
        if (name === '') return null;
        if (name === 'blank' || name === 'notBlank') return { kind, op: name } as AeGridCondition;
        // An empty field means no condition; text the browser cannot read as a number or a date
        // (a lone minus sign, half a date) is still being typed and changes nothing yet.
        if (from.value === '') return from.validity.badInput || second ? undefined : null;
        if (kind === 'text') {
          const filter: AeGridCondition = { kind, op: name as 'contains', value: from.value };
          if (matchCase.checked) filter.caseSensitive = true;
          return filter;
        }
        if (kind === 'number') {
          const a = numberOperand(from.value);
          if (a === null) return undefined;
          if (isRankOp(name)) {
            // A count of rows: whole and at least 1, or it is still being typed.
            return typeof a === 'number' && Number.isInteger(a) && a >= 1
              ? { kind, op: name as 'top', value: a }
              : undefined;
          }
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
      op.addEventListener('change', () => {
        sync();
        syncJoin();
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
      return { el: row, op, reset, read };
    };

    const first = conditionRow(false);
    const second = conditionRow(true);
    // AND / OR between the two conditions, shown once there is a second one.
    const joinName = `ae-grid-filter-join-${++joinCount}`;
    const join = h('div', 'filter-join', {
      role: 'radiogroup',
      'aria-label': msg('filterCombine'),
    });
    const radios = (['and', 'or'] as const).map((value) => {
      const radio = h('input', '', { type: 'radio', name: joinName, value });
      const label = h('label', 'popup-check');
      label.append(
        radio,
        h('span', '', undefined, msg(value === 'and' ? 'filterAnd' : 'filterOr')),
      );
      join.appendChild(label);
      radio.addEventListener('change', commit);
      return radio;
    });
    const syncJoin = () => {
      // Top N and bottom N stand alone.
      const alone = isRankOp(first.op.value);
      second.el.hidden = alone;
      join.hidden = alone || second.op.value === '';
    };
    condition.append(first.el, join, second.el);

    readAll = () => {
      const a = first.read();
      if (isRankOp(first.op.value)) return a;
      const b = second.read();
      if (a === undefined || b === undefined) return undefined;
      if (a === null || b === null) return a ?? b;
      return { kind: 'compound', join: radios[1].checked ? 'or' : 'and', conditions: [a, b] };
    };
    resetCondition = () => {
      // The condition part of the filter (all of it, unless it also has a value list).
      const part = filterParts(current).condition;
      const parts: AeGridCondition[] =
        part && part.kind === 'compound'
          ? part.conditions.filter((entry) => entry.kind === kind)
          : part && part.kind === kind
            ? [part as AeGridCondition]
            : [];
      first.reset(parts[0]);
      second.reset(parts[1]);
      const or = !!part && part.kind === 'compound' && part.join === 'or';
      radios[0].checked = !or;
      radios[1].checked = or;
      syncJoin();
    };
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
  /** The list without a search: the most frequent values and the selected ones. */
  let all: ValueItem[] = [];
  /** The items of `all` by key, so that a search result and the list share one item per value. */
  const byKey = new Map<string | number | null, ValueItem>();
  let visible: ValueItem[] = [];
  /** Values of the current filter that no listed item stands for (only when the list is cut). */
  let extras: Array<string | number | boolean | null> = [];
  let truncated = false;
  let loaded = false;
  let loading = false;
  let loadSeq = 0;
  let loadedOwn = 'null';
  /** What the note says about the list without a search. */
  let listNote = '';
  /** Searches over all values (a cut list only): the latest request, and its delay. */
  let searchSeq = 0;
  let searchTimer = 0;
  const format = new Intl.NumberFormat(options.locale);
  const collator = new Intl.Collator(options.locale, { numeric: true });

  const sortItems = (items: ValueItem[]) => {
    items.sort((a, b) => {
      // (Blanks) first.
      if (a.key === null || b.key === null) return a.key === null ? (b.key === null ? 0 : -1) : 1;
      if (col.type !== 'text') return (a.key as number) - (b.key as number);
      return collator.compare(a.label, b.label) || (a.label < b.label ? -1 : 1);
    });
  };
  /** Items for the values of an answer; a value that is already listed keeps its item. */
  const itemsOf = (result: DistinctValues): ValueItem[] => {
    const items: ValueItem[] = [];
    const extraKeys = new Set(extras.map((value) => setKey(col, value)));
    for (let i = 0; i < result.values.length; i++) {
      const key = result.values[i];
      const known = byKey.get(key);
      if (known) {
        items.push(known);
        continue;
      }
      const text = col.type === 'text' ? String(key) : options.labelOf(result.first[i]);
      items.push({
        key,
        value: col.type === 'boolean' ? key === 1 : key,
        label: (text || String(key)).slice(0, MAX_LABEL),
        // Server-side rows: a negative count is "not known" and shows nothing.
        detail: result.counts[i] >= 0 ? format.format(result.counts[i]) : '',
        checked: extraKeys.has(key),
      });
    }
    sortItems(items);
    return items;
  };
  /** A value chosen from search results joins the list, so it is still there without the search. */
  const adopt = (items: readonly ValueItem[]) => {
    let added = false;
    for (const item of items) {
      if (byKey.has(item.key)) continue;
      byKey.set(item.key, item);
      all.push(item);
      added = true;
    }
    if (!added) return;
    sortItems(all);
    const listed = new Set(all.map((item) => item.key));
    extras = extras.filter((value) => !listed.has(setKey(col, value)));
  };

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
      applyValues(checked.length === all.length ? null : { kind: 'set', values: checked });
      return;
    }
    const list = [...checked, ...extras];
    applyValues(list.length ? { kind: 'set', values: list } : null);
  };
  const toggle = (items: readonly ValueItem[], checked: boolean) => {
    for (const item of items) item.checked = checked;
    adopt(items);
    syncSelectAll();
    commitValues();
  };
  const list = createCheckList<ValueItem>(msg('filterValuesLabel'), toggle);
  values.append(search, selectAllField, list.el, note);

  const show = (items: ValueItem[], text: string, searching: boolean) => {
    visible = items;
    selectAllLabel.textContent = msg(searching ? 'filterSelectAllResults' : 'filterSelectAll');
    note.textContent = text;
    note.hidden = !text;
    list.setItems(visible);
    syncSelectAll();
    options.resized();
  };
  /** A cut list cannot be searched here: ask for the matches among all values. */
  const searchAll = (needle: string) => {
    const seq = ++searchSeq;
    values.setAttribute('aria-busy', 'true');
    void options.distinct({ search: needle, own: ownCondition() }).then((result) => {
      if (seq !== searchSeq) return;
      values.removeAttribute('aria-busy');
      if (!result) {
        show([], msg('filterValuesGone'), true);
        return;
      }
      const found = itemsOf(result);
      const blank = byKey.get(null);
      if (blank && blank.label.toLowerCase().includes(needle)) found.unshift(blank);
      show(
        found,
        result.more > 0
          ? !Number.isFinite(result.distinct)
            ? // Server-side rows: the server sent a part of the matches and no total.
              msg('filterSearchMorePartial', { listed: format.format(result.values.length) })
            : msg('filterSearchMore', {
                listed: format.format(result.values.length),
                distinct: format.format(result.distinct),
                more: format.format(result.more),
              })
          : '',
        true,
      );
    });
  };
  const showVisible = () => {
    const needle = search.value.trim().toLowerCase();
    clearTimeout(searchTimer);
    if (truncated && needle) {
      searchTimer = window.setTimeout(() => searchAll(needle), SEARCH_DELAY);
      return;
    }
    // Whatever search is under way no longer matters.
    searchSeq++;
    values.removeAttribute('aria-busy');
    show(
      needle ? all.filter((item) => item.label.toLowerCase().includes(needle)) : all,
      listNote,
      needle !== '',
    );
  };
  const resetChecks = () => {
    const filter = filterParts(current).set;
    extras = [];
    if (!filter) {
      // An include-only filter cannot say "all but these" for values that are not listed, so a
      // cut list starts empty and keeps exactly what is checked.
      for (const item of all) item.checked = !truncated;
      return;
    }
    const keys = new Set(filter.values.map((value) => setKey(col, value)));
    for (const item of all) item.checked = keys.has(item.key);
    if (truncated) extras = filter.values.filter((value) => !byKey.has(setKey(col, value)));
  };
  const load = () => {
    if (loaded || loading) return;
    loading = true;
    const seq = ++loadSeq;
    loadedOwn = ownKey();
    values.setAttribute('aria-busy', 'true');
    // The values of the column's filter are listed whatever their rank.
    const keep: Array<string | number> = [];
    const listed = filterParts(current).set;
    if (listed) {
      for (const value of listed.values.slice(0, MAX_SET_FILTER_VALUES)) {
        const key = setKey(col, value);
        if (key !== null) keep.push(key);
      }
    }
    void options.distinct({ keep, own: ownCondition() }).then((result) => {
      // Quick slice: the condition changed meanwhile and another list is on its way.
      if (seq !== loadSeq) return;
      loading = false;
      values.removeAttribute('aria-busy');
      if (!result) {
        note.textContent = msg('filterValuesGone');
        return;
      }
      loaded = true;
      byKey.clear();
      extras = [];
      const items = itemsOf(result);
      // Server-side rows: a negative number of blanks is "some, how many is not known".
      // Quick slice: beside a condition that leaves no blank row, a checked "(Blanks)" stays
      // listed like every other checked value, so the next change of the list does not drop it.
      const keptBlank =
        result.blanks === 0 && !!listed && listed.values.includes(null) && !!ownCondition();
      if (result.blanks !== 0 || keptBlank) {
        items.unshift({
          key: null,
          value: null,
          label: msg('filterBlanks'),
          detail: result.blanks > 0 ? format.format(result.blanks) : '',
          checked: false,
        });
      }
      all = items;
      for (const item of items) byKey.set(item.key, item);
      truncated = result.more > 0;
      listNote = truncated
        ? Number.isFinite(result.distinct)
          ? msg('filterTooMany', {
              listed: format.format(result.distinct - result.more),
              distinct: format.format(result.distinct),
            })
          : // Server-side rows: the server sent a part of the values and no total.
            msg('filterTooManyPartial', { listed: format.format(result.values.length) })
        : '';
      if (truncated) {
        search.placeholder = msg('filterSearchAll');
        search.setAttribute('aria-label', msg('filterSearchAll'));
      }
      resetChecks();
      showVisible();
    });
  };
  freshenValues = () => {
    if ((!loaded && !loading) || loadedOwn === ownKey()) return;
    loaded = false;
    loading = false;
    load();
  };
  search.addEventListener('input', showVisible);
  selectAll.addEventListener('change', () => {
    const checked = selectAll.checked;
    for (const item of visible) item.checked = checked;
    adopt(visible);
    list.refresh();
    syncSelectAll();
    commitValues();
  });

  // ------------------------------------------------------------ mode and actions
  const mode = h('select', 'popup-input', { part: 'popup-input' });
  mode.append(
    h('option', '', { value: 'condition' }, msg('filterModeCondition')),
    h('option', '', { value: 'values' }, msg('filterModeValues')),
    // Quick slice: a condition and a value list at the same time.
    h('option', '', { value: 'both' }, msg('filterModeBoth')),
  );
  // Quick slice: with both parts on display each has a heading and its own Clear.
  const partHead = (label: string, clearLabel: string, clearPart: () => void) => {
    const head = h('div', 'filter-part-head', { part: 'filter-part-head' });
    const button = h(
      'button',
      'popup-button filter-part-clear',
      { part: 'popup-button', type: 'button', 'aria-label': clearLabel },
      msg('clear'),
    );
    button.addEventListener('click', clearPart);
    head.append(h('span', 'filter-part-title', undefined, label), button);
    return { head, button };
  };
  const conditionHead = partHead(msg('filterModeCondition'), msg('filterClearCondition'), () => {
    clearTimeout(timer);
    pending = null;
    applyCondition(null);
    resetCondition();
    // The button is disabled now: focus goes to the part it cleared.
    condition.querySelector<HTMLElement>('.filter-condition-row select')?.focus();
  });
  const valuesHead = partHead(msg('filterModeValues'), msg('filterClearValues'), () => {
    applyValues(null);
    search.value = '';
    resetChecks();
    if (loaded) showVisible();
    search.focus();
  });
  both = () => !!kind && mode.value === 'both';
  syncParts = () => {
    const parts = filterParts(current);
    // In the panel only while both parts are on display.
    if (!both()) {
      conditionHead.head.remove();
      valuesHead.head.remove();
    } else if (!conditionHead.head.isConnected) {
      condition.prepend(conditionHead.head);
      values.prepend(valuesHead.head);
    }
    conditionHead.button.disabled = !parts.condition;
    valuesHead.button.disabled = !parts.set;
  };
  const showMode = () => {
    const byValues = !kind || mode.value !== 'condition';
    condition.hidden = !kind || mode.value === 'values';
    values.hidden = !byValues;
    syncParts();
    if (byValues) {
      freshenValues();
      load();
    }
    options.resized();
  };
  if (kind) {
    mode.value =
      current && current.kind === 'combined'
        ? 'both'
        : current && current.kind === 'set'
          ? 'values'
          : current && current.kind !== 'invalid'
            ? 'condition'
            : (col.filterMode ?? 'condition');
    mode.addEventListener('change', () => {
      // One part on display: a filter that had both keeps the one that is shown.
      if (current && current.kind === 'combined' && mode.value !== 'both') {
        flush();
        apply(mode.value === 'condition' ? current.condition : current.set);
      }
      showMode();
    });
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
