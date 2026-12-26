/**
 * Advanced filter slice: the builder. It edits a working copy of the public JSON
 * (`AeGridAdvancedFilter`) as nested lists of native form controls: per condition a column, an
 * operator and a value; per group how its entries are combined. Everything is reachable with Tab
 * and operated with the keys of the native controls, so there is no key handling of its own.
 */
import type {
  AeGridAdvancedCondition,
  AeGridAdvancedFilter,
  AeGridAdvancedGroup,
  AeGridColumnType,
} from '../types.js';
import { filterOf, isGroup, MAX_ADVANCED_DEPTH, MAX_ADVANCED_NODES } from './adv-model.js';
import { announce } from './announce.js';
import type { Col, ColumnLookup } from './contracts.js';
import { dateInputValue, describeFilter, numberOperand, orderOperands } from './filter-panel.js';
import type { MessageKey, Msg } from './messages.js';
import { h } from './popup.js';

export interface BuilderOptions {
  columns: ColumnLookup;
  /** Ids of the columns a condition can test, in display order. */
  order: readonly string[];
  current: AeGridAdvancedFilter | null;
  msg: Msg;
  /** Replace the grid's advanced filter (null removes it). */
  apply(filter: AeGridAdvancedFilter | null): void;
  close(): void;
  /** The builder changed size. */
  resized(): void;
}

export interface Builder {
  readonly el: HTMLElement;
  focus(): void;
}

type OpList = ReadonlyArray<readonly [op: string, label: MessageKey]>;

const OPS: Record<AeGridColumnType, OpList> = {
  text: [
    ['contains', 'opContains'],
    ['notContains', 'opNotContains'],
    ['equals', 'opEquals'],
    ['notEquals', 'opNotEquals'],
    ['startsWith', 'opStartsWith'],
    ['endsWith', 'opEndsWith'],
    ['blank', 'opBlank'],
    ['notBlank', 'opNotBlank'],
  ],
  number: [
    ['equals', 'opEquals'],
    ['notEquals', 'opNotEquals'],
    ['lt', 'opLt'],
    ['lte', 'opLte'],
    ['gt', 'opGt'],
    ['gte', 'opGte'],
    ['between', 'opBetween'],
    ['blank', 'opBlank'],
    ['notBlank', 'opNotBlank'],
  ],
  date: [
    ['equals', 'opOn'],
    ['notEquals', 'opNotOn'],
    ['before', 'opBefore'],
    ['after', 'opAfter'],
    ['between', 'opBetween'],
    ['blank', 'opBlank'],
    ['notBlank', 'opNotBlank'],
  ],
  boolean: [
    ['true', 'advOpIsTrue'],
    ['false', 'advOpIsFalse'],
    ['blank', 'opBlank'],
    ['notBlank', 'opNotBlank'],
  ],
};

interface DraftLeaf {
  uid: number;
  leaf: true;
  column: string;
  op: string;
  value: string;
  valueTo: string;
  /** A condition the controls cannot show (a list of values, say): kept as it is. */
  custom: AeGridAdvancedCondition | null;
  invalid: boolean;
}

interface DraftGroup {
  uid: number;
  leaf: false;
  op: 'and' | 'or' | 'not';
  items: Draft[];
}

type Draft = DraftLeaf | DraftGroup;

const unary = (op: string) =>
  op === 'blank' || op === 'notBlank' || op === 'true' || op === 'false';

export function buildAdvancedBuilder(options: BuilderOptions): Builder {
  const { columns, msg } = options;
  let uids = 0;
  const firstColumn = options.order[0] ?? '';

  const newLeaf = (column: string): DraftLeaf => {
    const col = columns.get(column);
    return {
      uid: ++uids,
      leaf: true,
      column,
      op: col ? OPS[col.type][0][0] : '',
      value: '',
      valueTo: '',
      custom: null,
      invalid: false,
    };
  };

  /** A condition as the controls show it; null when they cannot. */
  const shown = (
    entry: AeGridAdvancedCondition,
    col: Col,
  ): Pick<DraftLeaf, 'op' | 'value' | 'valueTo'> | null => {
    const filter = filterOf(entry);
    const text = (value: unknown) => (value === undefined || value === null ? '' : String(value));
    if (col.type === 'text' && filter.kind === 'text' && !filter.caseSensitive) {
      return { op: filter.op, value: filter.value ?? '', valueTo: '' };
    }
    if (col.type === 'number' && filter.kind === 'number') {
      return { op: filter.op, value: text(filter.value), valueTo: text(filter.valueTo) };
    }
    if (col.type === 'date' && filter.kind === 'date') {
      return {
        op: filter.op,
        value: dateInputValue(filter.value),
        valueTo: dateInputValue(filter.valueTo),
      };
    }
    if (col.type === 'boolean' && filter.kind === 'set') {
      const values = filter.values;
      const op =
        values.length === 1
          ? values[0] === true
            ? 'true'
            : values[0] === false
              ? 'false'
              : values[0] === null
                ? 'blank'
                : null
          : values.length === 2 && values.includes(true) && values.includes(false)
            ? 'notBlank'
            : null;
      return op ? { op, value: '', valueTo: '' } : null;
    }
    return null;
  };

  const toDraft = (entry: AeGridAdvancedCondition | AeGridAdvancedGroup): Draft => {
    if (isGroup(entry)) {
      return { uid: ++uids, leaf: false, op: entry.op, items: entry.conditions.map(toDraft) };
    }
    const leaf = newLeaf(entry.column);
    const col = columns.get(entry.column);
    const state = col && options.order.includes(col.id) ? shown(entry, col) : null;
    if (state) Object.assign(leaf, state);
    else leaf.custom = entry;
    return leaf;
  };

  /** The condition a row of controls describes; null while it is incomplete. */
  const fromDraft = (leaf: DraftLeaf): AeGridAdvancedCondition | null => {
    if (leaf.custom) return leaf.custom;
    const col = columns.get(leaf.column);
    if (!col) return null;
    const column = col.id;
    const op = leaf.op;
    if (col.type === 'boolean') {
      const values =
        op === 'true' ? [true] : op === 'false' ? [false] : op === 'blank' ? [null] : [true, false];
      return { column, kind: 'set', values };
    }
    if (op === 'blank' || op === 'notBlank') {
      return { column, kind: col.type, op } as AeGridAdvancedCondition;
    }
    if (col.type === 'text') {
      if (leaf.value === '') return null;
      return { column, kind: 'text', op: op as 'contains', value: leaf.value };
    }
    if (col.type === 'number') {
      const a = numberOperand(leaf.value);
      if (a === null) return null;
      if (op !== 'between') return { column, kind: 'number', op: op as 'equals', value: a };
      const b = numberOperand(leaf.valueTo);
      if (b === null) return null;
      const [low, high] = orderOperands(a, b);
      return { column, kind: 'number', op: 'between', value: low, valueTo: high };
    }
    if (leaf.value === '') return null;
    if (op !== 'between') return { column, kind: 'date', op: op as 'equals', value: leaf.value };
    if (leaf.valueTo === '') return null;
    const [from, to] =
      leaf.value <= leaf.valueTo ? [leaf.value, leaf.valueTo] : [leaf.valueTo, leaf.value];
    return { column, kind: 'date', op: 'between', value: from, valueTo: to };
  };

  const root: DraftGroup = options.current
    ? (toDraft(options.current) as DraftGroup)
    : { uid: ++uids, leaf: false, op: 'and', items: firstColumn ? [newLeaf(firstColumn)] : [] };

  const count = (node: Draft): number =>
    node.leaf ? 1 : 1 + node.items.reduce((sum, item) => sum + count(item), 0);

  const el = h('div', 'adv-builder', { part: 'advanced-filter-builder' });
  const tree = h('div', 'adv-tree');
  const error = h('div', 'popup-note adv-error', { part: 'popup-note', role: 'status' });
  const button = (label: MessageKey, extra = '') =>
    h(
      'button',
      `popup-button ${extra}`.trim(),
      { part: 'popup-button', type: 'button' },
      msg(label),
    );
  const applyButton = button('advApply', 'adv-apply');
  const cancelButton = button('advCancel');
  const clearButton = button('clear');
  const actions = h('div', 'popup-actions');
  actions.append(clearButton, cancelButton, applyButton);
  el.append(
    h('div', 'popup-title', { part: 'popup-title' }, msg('advTitle')),
    tree,
    error,
    actions,
  );

  const focusKey = (key: string) => {
    for (const control of tree.querySelectorAll<HTMLElement>('[data-k]')) {
      if (control.getAttribute('data-k') === key) {
        control.focus({ preventScroll: false });
        return;
      }
    }
    applyButton.focus();
  };

  const removeButton = (label: MessageKey, key: string) =>
    h('button', 'popup-button adv-remove', {
      part: 'popup-button',
      type: 'button',
      'aria-label': msg(label),
      title: msg(label),
      'data-k': key,
    });

  const select = (
    label: string,
    key: string,
    entries: ReadonlyArray<readonly [string, string]>,
  ) => {
    const control = h('select', 'popup-input', {
      part: 'popup-input',
      'aria-label': label,
      'data-k': key,
    });
    for (const [value, text] of entries) control.appendChild(h('option', '', { value }, text));
    return control;
  };

  const columnEntries: Array<readonly [string, string]> = [];
  for (const id of options.order) {
    const col = columns.get(id);
    if (col) columnEntries.push([id, col.header || id]);
  }

  const renderLeaf = (leaf: DraftLeaf, parent: DraftGroup, index: number): HTMLElement => {
    const row = h('div', 'adv-condition', {
      role: 'group',
      'aria-label': msg('advConditionLabel', { index: index + 1 }),
    });
    const remove = removeButton('advRemoveCondition', `${leaf.uid}:remove`);
    remove.addEventListener('click', () => {
      parent.items.splice(parent.items.indexOf(leaf), 1);
      render(`${parent.uid}:add`);
    });
    const col = columns.get(leaf.column);
    if (leaf.custom || !col) {
      const name = col ? col.header || col.id : leaf.column;
      const text = leaf.custom ? `${name} ${describeFilter(filterOf(leaf.custom), msg)}` : name;
      row.append(h('span', 'adv-custom', undefined, text), remove);
      return row;
    }
    const column = select(msg('advColumn'), `${leaf.uid}:col`, columnEntries);
    column.value = leaf.column;
    column.addEventListener('change', () => {
      Object.assign(leaf, newLeaf(column.value), { uid: leaf.uid });
      render(`${leaf.uid}:col`);
    });
    const op = select(
      msg('advOperator'),
      `${leaf.uid}:op`,
      OPS[col.type].map(([value, label]) => [value, msg(label)] as const),
    );
    op.value = leaf.op;
    op.addEventListener('change', () => {
      leaf.op = op.value;
      leaf.invalid = false;
      render(`${leaf.uid}:op`);
    });
    row.append(column, op);
    if (!unary(leaf.op)) {
      const between = leaf.op === 'between';
      const input = (label: MessageKey, key: 'value' | 'valueTo') => {
        const attributes: Record<string, string> = {
          part: 'popup-input',
          type: col.type === 'text' ? 'text' : col.type,
          'aria-label': msg(label),
          'data-k': `${leaf.uid}:${key}`,
        };
        if (col.type === 'number') attributes.step = 'any';
        if (leaf.invalid) attributes['aria-invalid'] = 'true';
        const control = h('input', 'popup-input', attributes);
        control.value = leaf[key];
        control.addEventListener('input', () => {
          leaf[key] = control.value;
          if (leaf.invalid) {
            leaf.invalid = false;
            for (const other of row.querySelectorAll('input'))
              other.removeAttribute('aria-invalid');
          }
        });
        control.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          commit();
        });
        return control;
      };
      row.appendChild(input(between ? 'filterFrom' : 'filterValue', 'value'));
      if (between) row.appendChild(input('filterTo', 'valueTo'));
    }
    row.appendChild(remove);
    return row;
  };

  const renderGroup = (
    group: DraftGroup,
    parent: DraftGroup | null,
    level: number,
  ): HTMLElement => {
    const box = h('div', 'adv-group', {
      role: 'group',
      'aria-label': msg('advGroupLabel', { level }),
    });
    const head = h('div', 'adv-group-head');
    const entries: Array<readonly [string, string]> = [
      ['and', msg('advMatchAll')],
      ['or', msg('advMatchAny')],
    ];
    // The outermost group is AND or OR, as the public JSON says.
    if (parent) entries.push(['not', msg('advMatchNone')]);
    const op = select(msg('advMatchLabel'), `${group.uid}:op`, entries);
    op.value = group.op;
    op.addEventListener('change', () => {
      group.op = op.value as DraftGroup['op'];
    });
    head.appendChild(op);
    if (parent) {
      const remove = removeButton('advRemoveGroup', `${group.uid}:remove`);
      remove.addEventListener('click', () => {
        parent.items.splice(parent.items.indexOf(group), 1);
        render(`${parent.uid}:add`);
      });
      head.appendChild(remove);
    }
    const list = h('ul', 'adv-list', { role: 'list' });
    group.items.forEach((item, index) => {
      const entry = h('li', 'adv-item');
      entry.appendChild(
        item.leaf ? renderLeaf(item, group, index) : renderGroup(item, group, level + 1),
      );
      list.appendChild(entry);
    });
    const full = count(root) >= MAX_ADVANCED_NODES || !firstColumn;
    const addCondition = button('advAddCondition');
    addCondition.setAttribute('data-k', `${group.uid}:add`);
    addCondition.disabled = full;
    addCondition.addEventListener('click', () => {
      const leaf = newLeaf(firstColumn);
      group.items.push(leaf);
      render(`${leaf.uid}:col`);
    });
    const addGroup = button('advAddGroup');
    addGroup.setAttribute('data-k', `${group.uid}:addGroup`);
    addGroup.disabled = full || level >= MAX_ADVANCED_DEPTH;
    addGroup.addEventListener('click', () => {
      const inner: DraftGroup = {
        uid: ++uids,
        leaf: false,
        op: group.op === 'or' ? 'and' : 'or',
        items: [newLeaf(firstColumn)],
      };
      group.items.push(inner);
      render(`${inner.uid}:op`);
    });
    const groupActions = h('div', 'adv-group-actions');
    groupActions.append(addCondition, addGroup);
    box.append(head, list, groupActions);
    return box;
  };

  function render(focus?: string): void {
    tree.replaceChildren(renderGroup(root, null, 1));
    error.textContent = '';
    if (focus !== undefined) focusKey(focus);
    options.resized();
  }

  /** Build the filter the controls describe and hand it to the grid, or point at what is missing. */
  function commit(): void {
    let firstInvalid: DraftLeaf | null = null;
    const build = (node: Draft): AeGridAdvancedCondition | AeGridAdvancedGroup | null => {
      if (node.leaf) {
        const condition = fromDraft(node);
        node.invalid = condition === null;
        if (!condition) firstInvalid ??= node;
        return condition;
      }
      const conditions = [];
      for (const item of node.items) {
        const entry = build(item);
        if (entry) conditions.push(entry);
      }
      return conditions.length ? { op: node.op, conditions } : null;
    };
    const filter = build(root) as AeGridAdvancedFilter | null;
    const invalid = firstInvalid as DraftLeaf | null;
    if (invalid) {
      render(`${invalid.uid}:value`);
      error.textContent = msg('advIncomplete');
      announce(msg('advIncomplete'));
      return;
    }
    options.apply(filter);
    options.close();
  }

  applyButton.addEventListener('click', commit);
  cancelButton.addEventListener('click', () => options.close());
  clearButton.addEventListener('click', () => {
    options.apply(null);
    options.close();
  });
  render();

  return {
    el,
    focus: () => focusKey(`${root.uid}:op`),
  };
}
