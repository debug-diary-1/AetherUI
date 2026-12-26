/**
 * Advanced filter slice: the grid-level filter expression as data. This module validates the
 * public JSON (`grid.advancedFilter`), describes it in words, and reads and writes the typed
 * form shown in the advanced filter bar. Nothing here touches rows; evaluation is in
 * `pipeline-core.ts`.
 */
import type {
  AeGridAdvancedCondition,
  AeGridAdvancedFilter,
  AeGridAdvancedGroup,
  AeGridFilter,
} from '../types.js';
import type { AdvancedNode, Col, ColumnLookup } from './contracts.js';
import { lex } from './expr-lex.js';
import type { Token } from './expr-lex.js';
import { describeFilter, numberOperand } from './filter-panel.js';
import { toEpoch } from './format.js';
import type { MessageKey, Msg } from './messages.js';
import { normalizeFilter } from './view-state.js';
import { warn } from './warn.js';

/** Groups nest this deep at most (the outermost group is level 1). */
export const MAX_ADVANCED_DEPTH = 5;
/** Most conditions and groups of one advanced filter. */
export const MAX_ADVANCED_NODES = 200;
/** Longest typed expression that is parsed. */
export const MAX_EXPRESSION_LENGTH = 4000;

type Entry = AeGridAdvancedCondition | AeGridAdvancedGroup;

export interface ResolvedAdvanced {
  /** The validated filter as public JSON, or null for none. */
  tree: AeGridAdvancedFilter | null;
  /** The same tree resolved against the columns, for the pipeline. */
  spec: AdvancedNode | null;
}

const NONE: ResolvedAdvanced = { tree: null, spec: null };

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isGroup(entry: Entry): entry is AeGridAdvancedGroup {
  return Array.isArray((entry as AeGridAdvancedGroup).conditions);
}

/**
 * A clean copy of an advanced filter, resolved against the columns. A condition that cannot be
 * understood (unknown column, bad operator or operand) is kept as `kind: 'invalid'`, and a filter
 * that is nested too deep or has too many entries is replaced by one invalid condition; either
 * way no rows match, so a mistake never shows unfiltered rows as the answer.
 */
export function normalizeAdvanced(input: unknown, columns: ColumnLookup): ResolvedAdvanced {
  if (input === null || input === undefined) return NONE;
  if (!isObject(input)) {
    warn('advancedFilter must be an object { op, conditions } or null and was ignored');
    return NONE;
  }
  let nodes = 0;
  let over = false;
  const invalid = (column: string): [Entry, AdvancedNode] => [
    { column, kind: 'invalid' },
    { col: null, filter: { kind: 'invalid' } },
  ];
  const visit = (raw: unknown, depth: number, what: string): [Entry, AdvancedNode] | null => {
    if (++nodes > MAX_ADVANCED_NODES) {
      over = true;
      return null;
    }
    if (!isObject(raw)) {
      warn(`${what} is not a condition or a group, so no rows match the advanced filter`);
      return invalid('');
    }
    // Own members only: a hostile prototype must not supply an operator or conditions.
    const own = (key: string): unknown =>
      Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : undefined;
    const list = own('conditions');
    if (Array.isArray(list)) {
      const op = own('op');
      if (op !== 'and' && op !== 'or' && op !== 'not') {
        warn(`${what}.op must be "and", "or" or "not", so no rows match the advanced filter`);
        return invalid('');
      }
      if (depth > MAX_ADVANCED_DEPTH) {
        over = true;
        return null;
      }
      const trees: Entry[] = [];
      const specs: AdvancedNode[] = [];
      for (let i = 0; i < list.length && !over; i++) {
        const kid = visit(list[i], depth + 1, `${what}.conditions[${i}]`);
        if (kid) {
          trees.push(kid[0]);
          specs.push(kid[1]);
        }
      }
      // A group without conditions says nothing and is left out.
      if (trees.length === 0) return null;
      return [
        { op, conditions: trees },
        { op, items: specs },
      ];
    }
    const id = own('column');
    const col = typeof id === 'string' ? columns.get(id) : undefined;
    if (!col || !col.filterable || col.special) {
      warn(
        `${what} names a column that is unknown or not filterable, so no rows match the advanced filter`,
      );
      return invalid(typeof id === 'string' ? id.slice(0, 200) : '');
    }
    const copy: Record<string, unknown> = {};
    for (const key of ['kind', 'op', 'value', 'valueTo', 'caseSensitive', 'values']) {
      copy[key] = own(key);
    }
    // The kind may be left out: it is then the one that fits the column's type.
    if (copy.kind === undefined) copy.kind = col.type === 'boolean' ? 'set' : col.type;
    const filter = normalizeFilter(copy, what);
    if (filter.kind === 'number' && (filter.op === 'top' || filter.op === 'bottom')) {
      // "The N largest" is a statement about all rows of a column, not a test of one row, so it
      // cannot be part of an expression; it stays a column filter.
      warn(
        `${what} uses "${filter.op}", which only a column filter can do, so no rows match the advanced filter`,
      );
      return invalid(col.id);
    }
    return [{ column: col.id, ...filter } as AeGridAdvancedCondition, { col, filter }];
  };
  const result = visit(input, 1, 'advancedFilter');
  if (over) {
    warn(
      `advancedFilter is nested deeper than ${MAX_ADVANCED_DEPTH} groups or has more than ${MAX_ADVANCED_NODES} entries, so no rows match it`,
    );
    const [tree, spec] = invalid('');
    return { tree: { op: 'and', conditions: [tree] }, spec: { op: 'and', items: [spec] } };
  }
  if (!result) return NONE;
  const [tree, spec] = result;
  // The outermost entry is always an AND or OR group.
  if (!isGroup(tree) || tree.op === 'not') {
    return { tree: { op: 'and', conditions: [tree] }, spec: { op: 'and', items: [spec] } };
  }
  return { tree: tree as AeGridAdvancedFilter, spec };
}

/** The filter part of a condition (everything but `column`). */
export function filterOf(leaf: AeGridAdvancedCondition): AeGridFilter {
  const { column: _column, ...filter } = leaf;
  return filter as AeGridFilter;
}

/**
 * One readable line for a filter: `Country equals "Norway" AND (Total > 100 OR Status is blank)`.
 */
export function summarize(
  tree: AeGridAdvancedFilter | null,
  columns: ColumnLookup,
  msg: Msg,
): string {
  if (!tree) return '';
  const joins: Record<string, MessageKey> = { and: 'advAnd', or: 'advOr', not: 'advAnd' };
  const text = (entry: Entry, nested: boolean): string => {
    if (!isGroup(entry)) {
      const col = columns.get(entry.column);
      const name = col ? col.header || col.id : entry.column;
      return `${name} ${describeFilter(filterOf(entry), msg)}`.trim();
    }
    const parts = entry.conditions.map((kid) => text(kid, true));
    const joined = parts.join(` ${msg(joins[entry.op])} `);
    if (entry.op === 'not') return `${msg('advNot')} (${joined})`;
    return nested && parts.length > 1 ? `(${joined})` : joined;
  };
  return text(tree, false);
}

// ------------------------------------------------------------------ typed expressions

/** A column by what a person would type: its id, its header, or its header in any letter case. */
export function findColumn(name: string, columns: ColumnLookup): Col | undefined {
  const exact = columns.get(name);
  if (exact && !exact.special) return exact;
  const lower = name.toLowerCase();
  let loose: Col | undefined;
  for (const col of columns.all) {
    if (col.special) continue;
    if (col.header === name) return col;
    if (!loose && (col.header.toLowerCase() === lower || col.id.toLowerCase() === lower)) {
      loose = col;
    }
  }
  return loose;
}

export interface ExpressionError {
  /** Message key of what is wrong. */
  key: MessageKey;
  /** Zero-based position in the text. */
  pos: number;
  /** The name the message is about, when it has one. */
  name?: string;
}

export type ExpressionResult =
  | { ok: true; filter: AeGridAdvancedFilter | null }
  | { ok: false; error: ExpressionError };

const COMPARISONS = ['=', '!=', '<>', '<', '<=', '>', '>='];
const TEXT_WORDS: Record<string, 'contains' | 'startsWith' | 'endsWith'> = {
  contains: 'contains',
  startswith: 'startsWith',
  endswith: 'endsWith',
};

/**
 * Parse a typed filter expression into advanced-filter JSON. The grammar is fixed:
 *
 * ```
 * or        := and ( OR and )*
 * and       := not ( AND not )*
 * not       := NOT not | "(" or ")" | condition
 * condition := column ( = | != | <> | < | <= | > | >= | contains | startsWith | endsWith ) value
 *            | column blank
 * column    := [name] | "name" | 'name' | name
 * value     := number | "text" | 'text' | word | true | false
 * ```
 *
 * It is a recursive-descent parser over tokens; nothing in the text is ever evaluated as code.
 */
export function parseExpression(text: string, columns: ColumnLookup): ExpressionResult {
  if (text.trim() === '') return { ok: true, filter: null };
  if (text.length > MAX_EXPRESSION_LENGTH) {
    return { ok: false, error: { key: 'advErrTooComplex', pos: MAX_EXPRESSION_LENGTH } };
  }
  const tokens = lex(text, 2000);
  if (!Array.isArray(tokens)) {
    const key: MessageKey =
      tokens.failure === 'string' || tokens.failure === 'ref'
        ? 'advErrUnclosed'
        : tokens.failure === 'long'
          ? 'advErrTooComplex'
          : 'advErrCharacter';
    return { ok: false, error: { key, pos: tokens.pos } };
  }
  let at = 0;
  let nodes = 0;
  class Failure {
    constructor(readonly error: ExpressionError) {}
  }
  const fail = (key: MessageKey, token: Token, name?: string): never => {
    throw new Failure({ key, pos: token.pos, name });
  };
  const peek = () => tokens[at];
  const word = (token: Token, name: string) =>
    token.type === 'word' && token.text.toLowerCase() === name;
  const count = (token: Token) => {
    if (++nodes > MAX_ADVANCED_NODES) fail('advErrTooComplex', token);
  };

  const condition = (): Entry => {
    const first = tokens[at++];
    if (first.type !== 'ref' && first.type !== 'str' && first.type !== 'word') {
      return fail('advErrColumn', first);
    }
    const col = findColumn(first.text, columns);
    if (!col || !col.filterable) return fail('advErrUnknownColumn', first, first.text);
    const name = col.header || col.id;
    const opToken = tokens[at++];
    count(first);
    if (word(opToken, 'blank')) {
      return col.type === 'boolean'
        ? { column: col.id, kind: 'set', values: [null] }
        : ({ column: col.id, kind: col.type, op: 'blank' } as AeGridAdvancedCondition);
    }
    const textOp = opToken.type === 'word' ? TEXT_WORDS[opToken.text.toLowerCase()] : undefined;
    if (!textOp && !(opToken.type === 'op' && COMPARISONS.includes(opToken.text))) {
      return fail('advErrOperator', opToken);
    }
    let valueToken = tokens[at++];
    let negative = false;
    if (valueToken.type === 'op' && valueToken.text === '-' && peek().type === 'num') {
      negative = true;
      valueToken = tokens[at++];
    }
    if (valueToken.type !== 'num' && valueToken.type !== 'str' && valueToken.type !== 'word') {
      return fail('advErrValue', valueToken);
    }
    const raw = (negative ? '-' : '') + valueToken.text;
    if (textOp) return { column: col.id, kind: 'text', op: textOp, value: raw };
    const op = opToken.text === '<>' ? '!=' : opToken.text;
    if (col.type === 'text') {
      if (op !== '=' && op !== '!=') return fail('advErrOperatorType', opToken, name);
      return { column: col.id, kind: 'text', op: op === '=' ? 'equals' : 'notEquals', value: raw };
    }
    if (col.type === 'boolean') {
      const value = raw.toLowerCase();
      if (value !== 'true' && value !== 'false') return fail('advErrBoolean', valueToken);
      if (op !== '=') return fail('advErrOperatorType', opToken, name);
      return { column: col.id, kind: 'set', values: [value === 'true'] };
    }
    if (col.type === 'number') {
      const value = valueToken.type === 'word' ? null : numberOperand(raw);
      if (value === null) return fail('advErrNumber', valueToken);
      const ops: Record<string, 'equals' | 'notEquals' | 'lt' | 'lte' | 'gt' | 'gte'> = {
        '=': 'equals',
        '!=': 'notEquals',
        '<': 'lt',
        '<=': 'lte',
        '>': 'gt',
        '>=': 'gte',
      };
      return { column: col.id, kind: 'number', op: ops[op], value };
    }
    const ops: Record<string, 'equals' | 'notEquals' | 'before' | 'after'> = {
      '=': 'equals',
      '!=': 'notEquals',
      '<': 'before',
      '>': 'after',
    };
    if (!ops[op]) return fail('advErrOperatorType', opToken, name);
    const date: string | number = valueToken.type === 'num' ? Number(raw) : raw;
    if (Number.isNaN(toEpoch(date)) || raw.length > 64) return fail('advErrDate', valueToken);
    return { column: col.id, kind: 'date', op: ops[op], value: date };
  };

  // `level` counts open parentheses and NOTs, which is what bounds the recursion.
  const not = (level: number): Entry => {
    const token = peek();
    if (level > 32) fail('advErrTooComplex', token);
    if (word(token, 'not')) {
      at++;
      count(token);
      return { op: 'not', conditions: [not(level + 1)] };
    }
    if (token.type === 'op' && token.text === '(') {
      at++;
      const inner = or(level + 1);
      const close = tokens[at++];
      if (!(close.type === 'op' && close.text === ')')) fail('advErrParen', close);
      return inner;
    }
    return condition();
  };
  const chain = (keyword: 'and' | 'or', next: (level: number) => Entry, level: number): Entry => {
    const start = peek();
    const first = next(level);
    // Without an operator the entry stands for itself.
    if (!word(peek(), keyword)) return first;
    count(start);
    const conditions = [first];
    while (word(peek(), keyword)) {
      at++;
      conditions.push(next(level));
    }
    return { op: keyword, conditions };
  };
  const and = (level: number): Entry => chain('and', not, level);
  const or = (level: number): Entry => chain('or', and, level);
  const depthOf = (entry: Entry): number =>
    isGroup(entry) ? 1 + Math.max(0, ...entry.conditions.map(depthOf)) : 0;

  try {
    const entry = or(0);
    const rest = peek();
    if (rest.type !== 'end') fail('advErrEnd', rest);
    const filter: AeGridAdvancedFilter =
      isGroup(entry) && entry.op !== 'not'
        ? (entry as AeGridAdvancedFilter)
        : { op: 'and', conditions: [entry] };
    if (depthOf(filter) > MAX_ADVANCED_DEPTH) fail('advErrTooComplex', tokens[0]);
    return { ok: true, filter };
  } catch (error) {
    if (error instanceof Failure) return { ok: false, error: error.error };
    throw error;
  }
}

function quote(text: string): string {
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * The typed form of a filter, such that `parseExpression` reads it back as an equivalent filter;
 * null when the filter has a condition the grammar cannot say (a list of values, a range of
 * dates, a case-sensitive comparison).
 */
export function toExpression(
  tree: AeGridAdvancedFilter | null,
  columns: ColumnLookup,
): string | null {
  if (!tree) return '';
  const nameOf = (col: Col): string | null => {
    for (const name of [col.header, col.id]) {
      if (name && !/[[\]]/.test(name) && findColumn(name, columns) === col) return `[${name}]`;
    }
    return null;
  };
  const leaf = (entry: AeGridAdvancedCondition): string | null => {
    const col = columns.get(entry.column);
    const name = col ? nameOf(col) : null;
    if (!col || name === null) return null;
    const filter = filterOf(entry);
    const not = (text: string) => `NOT ${text}`;
    switch (filter.kind) {
      case 'text': {
        if (filter.caseSensitive) return null;
        if (filter.op === 'blank') return col.type === 'boolean' ? null : `${name} blank`;
        if (filter.op === 'notBlank') return col.type === 'boolean' ? null : not(`${name} blank`);
        const value = quote(filter.value ?? '');
        if (filter.op === 'equals' || filter.op === 'notEquals') {
          // `=` on another type of column is that type's comparison, not a text one.
          if (col.type !== 'text') return null;
          return `${name} ${filter.op === 'equals' ? '=' : '!='} ${value}`;
        }
        if (filter.op === 'notContains') return not(`${name} contains ${value}`);
        return `${name} ${filter.op} ${value}`;
      }
      case 'number': {
        if (col.type !== 'number') return null;
        if (filter.op === 'blank') return `${name} blank`;
        if (filter.op === 'notBlank') return not(`${name} blank`);
        const value = String(filter.value);
        if (filter.op === 'between') {
          return `(${name} >= ${value} AND ${name} <= ${String(filter.valueTo)})`;
        }
        // (Top and bottom N never get here: they are refused as conditions.)
        if (filter.op === 'top' || filter.op === 'bottom') return null;
        const ops = { equals: '=', notEquals: '!=', lt: '<', lte: '<=', gt: '>', gte: '>=' };
        return `${name} ${ops[filter.op]} ${value}`;
      }
      case 'date': {
        if (col.type !== 'date') return null;
        if (filter.op === 'blank') return `${name} blank`;
        if (filter.op === 'notBlank') return not(`${name} blank`);
        if (filter.op === 'between') return null;
        const ops = { equals: '=', notEquals: '!=', before: '<', after: '>' };
        const value =
          typeof filter.value === 'number' ? String(filter.value) : quote(filter.value ?? '');
        return `${name} ${ops[filter.op]} ${value}`;
      }
      case 'set': {
        if (col.type !== 'boolean' || filter.values.length !== 1) return null;
        const value = filter.values[0];
        if (value === null) return `${name} blank`;
        return typeof value === 'boolean' ? `${name} = ${value}` : null;
      }
      default:
        return null;
    }
  };
  const text = (entry: Entry, nested: boolean): string | null => {
    if (!isGroup(entry)) return leaf(entry);
    const parts: string[] = [];
    for (const kid of entry.conditions) {
      const part = text(kid, true);
      if (part === null) return null;
      parts.push(part);
    }
    if (entry.op === 'not') return `NOT (${parts.join(' AND ')})`;
    const joined = parts.join(entry.op === 'and' ? ' AND ' : ' OR ');
    return nested && parts.length > 1 ? `(${joined})` : joined;
  };
  return text(tree, false);
}
