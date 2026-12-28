/**
 * Calculated columns slice: the formula language on the main thread. `parseFormula` turns the
 * text of `column.formula` into a small JSON tree (never into code); `planFormulas` orders the
 * calculated columns by what they refer to and finds the ones that cannot be computed. The tree
 * is evaluated by `calc` in the pipeline core (internal/pipeline-core.ts), here and in the
 * Worker. See INTERNALS.md, "Calculated columns".
 */
import type { AeGridFormulaIssue } from '../types.js';
import type { Col } from './contracts.js';
import { lex } from './expr-lex.js';
import type { Token } from './expr-lex.js';
import {
  formulaBudget,
  formulaCall,
  formulaColumnCost,
  formulaNumber,
  formulaOperator,
  formulaText,
  formulaWork,
  scalarSize,
} from './formula-cost.js';
import type {
  FormulaColumnCost,
  FormulaShape,
  FormulaSize,
  FormulaVerdict,
  FormulaWork,
} from './formula-cost.js';
import { PackedText } from './packed-text.js';
import type { CoreCalcNode } from './pipeline-core.js';

export const MAX_FORMULA_LENGTH = 1000;
export const MAX_FORMULA_NODES = 500;
/** How many calculated columns may build on one another. */
export const MAX_FORMULA_DEPTH = 16;
/** How many calculated columns a grid computes; each is a column of the data's length. */
export const MAX_FORMULA_COLUMNS = 64;
const MAX_NESTING = 48;
const MAX_ARGUMENTS = 50;

/** Prefix of the field of a calculated column: its values are not a field of the data. */
export const CALC_FIELD = '\u0001calc\u0001';

export type FormulaIssueCode = AeGridFormulaIssue['code'];

/** What a column that cannot be computed shows in every cell. */
export const ISSUE_MARKERS: Record<FormulaIssueCode, string> = {
  syntax: '#ERROR',
  'too-long': '#ERROR',
  'too-complex': '#ERROR',
  arguments: '#ERROR',
  'too-deep': '#ERROR',
  'too-many': '#ERROR',
  'unknown-function': '#NAME?',
  'unknown-column': '#REF!',
  'depends-on-error': '#REF!',
  cycle: '#CYCLE!',
  'big-integer': '#NUM!',
  'too-expensive': '#ERROR',
};

/**
 * What a cell shows when its row could not be computed, by the code the core gives. The last
 * is the row that read a cell in error of another calculated column: the marker a column shows
 * that reads a column which cannot be computed at all (`depends-on-error`).
 */
export const ROW_MARKERS = ['', '#DIV/0!', '#VALUE!', '#NUM!', '#REF!'] as const;

/** Least and most arguments of every function. */
const FUNCTIONS = new Map<string, readonly [number, number]>([
  ['ROUND', [1, 2]],
  ['FLOOR', [1, 1]],
  ['CEIL', [1, 1]],
  ['ABS', [1, 1]],
  ['MIN', [1, MAX_ARGUMENTS]],
  ['MAX', [1, MAX_ARGUMENTS]],
  ['IF', [2, 3]],
  ['COALESCE', [1, MAX_ARGUMENTS]],
  ['LEN', [1, 1]],
  ['LOWER', [1, 1]],
  ['UPPER', [1, 1]],
  ['TRIM', [1, 1]],
  ['CONCAT', [1, MAX_ARGUMENTS]],
  ['LEFT', [1, 2]],
  ['RIGHT', [1, 2]],
  ['MID', [3, 3]],
  ['YEAR', [1, 1]],
  ['MONTH', [1, 1]],
  ['DAY', [1, 1]],
  ['DATEDIFF', [2, 3]],
  ['ISBLANK', [1, 1]],
]);

export type ParsedFormula =
  | { ok: true; ast: CoreCalcNode; refs: string[] }
  | { ok: false; code: FormulaIssueCode; pos: number; name?: string };

class ParseFailure {
  constructor(
    readonly code: FormulaIssueCode,
    readonly pos: number,
    readonly name?: string,
  ) {}
}

const COMPARISONS = ['=', '<>', '!=', '<', '<=', '>', '>='];

/**
 * Parse a formula. Column references become indices into `refs` (the ids as written, each once).
 *
 *   or := and { OR and }        and := not { AND not }       not := NOT not | cmp
 *   cmp := add [ (= <> != < <= > >=) add ]                   add := mul { (+ -) mul }
 *   mul := pow { (* / %) pow }  pow := unary { ^ unary }     unary := (- +) unary | primary
 *   primary := number | "text" | [column] | TRUE | FALSE | NAME ( args ) | ( or )
 */
export function parseFormula(text: string): ParsedFormula {
  if (text.length > MAX_FORMULA_LENGTH) return { ok: false, code: 'too-long', pos: 0 };
  const tokens = lex(text, MAX_FORMULA_LENGTH);
  if (!Array.isArray(tokens)) {
    return {
      ok: false,
      code: tokens.failure === 'long' ? 'too-complex' : 'syntax',
      pos: tokens.pos,
    };
  }
  const refs: string[] = [];
  let at = 0;
  let nodes = 0;
  const peek = (): Token => tokens[at];
  const isOp = (text: string) => peek().type === 'op' && peek().text === text;
  const isWord = (word: string) => peek().type === 'word' && peek().text.toUpperCase() === word;
  const node = (...parts: unknown[]): CoreCalcNode => {
    if (++nodes > MAX_FORMULA_NODES) throw new ParseFailure('too-complex', peek().pos);
    return parts;
  };
  const deeper = (level: number): number => {
    if (level >= MAX_NESTING) throw new ParseFailure('too-complex', peek().pos);
    return level + 1;
  };

  const primary = (level: number): CoreCalcNode => {
    const token = peek();
    if (token.type === 'num') {
      at++;
      return node('n', Number(token.text));
    }
    if (token.type === 'str') {
      at++;
      return node('s', token.text);
    }
    if (token.type === 'ref') {
      at++;
      if (token.text === '') throw new ParseFailure('syntax', token.pos);
      let index = refs.indexOf(token.text);
      if (index < 0) index = refs.push(token.text) - 1;
      return node('r', index);
    }
    if (token.type === 'word') {
      const name = token.text.toUpperCase();
      at++;
      if (!isOp('(')) {
        if (name === 'TRUE') return node('b', true);
        if (name === 'FALSE') return node('b', false);
        // A bare word is neither a column (those are in brackets) nor a function call.
        throw new ParseFailure(
          FUNCTIONS.has(name) ? 'syntax' : 'unknown-function',
          token.pos,
          name,
        );
      }
      const limits = FUNCTIONS.get(name);
      if (!limits) throw new ParseFailure('unknown-function', token.pos, token.text);
      at++;
      const args: CoreCalcNode[] = [];
      if (!isOp(')')) {
        for (;;) {
          if (args.length >= MAX_ARGUMENTS) throw new ParseFailure('arguments', peek().pos, name);
          args.push(or(deeper(level)));
          if (!isOp(',')) break;
          at++;
        }
      }
      if (!isOp(')')) throw new ParseFailure('syntax', peek().pos);
      at++;
      if (args.length < limits[0] || args.length > limits[1]) {
        throw new ParseFailure('arguments', token.pos, name);
      }
      return node('f', name, args);
    }
    if (isOp('(')) {
      at++;
      const inner = or(deeper(level));
      if (!isOp(')')) throw new ParseFailure('syntax', peek().pos);
      at++;
      return inner;
    }
    throw new ParseFailure('syntax', token.pos);
  };

  const unary = (level: number): CoreCalcNode => {
    if (isOp('-')) {
      at++;
      return node('u', unary(deeper(level)));
    }
    if (isOp('+')) {
      at++;
      return node('p', unary(deeper(level)));
    }
    return primary(level);
  };

  const binary = (
    next: (level: number) => CoreCalcNode,
    ops: readonly string[],
  ): ((level: number) => CoreCalcNode) => {
    return (level) => {
      let left = next(level);
      while (peek().type === 'op' && ops.includes(peek().text)) {
        const op = peek().text;
        at++;
        left = node('o', op, left, next(level));
      }
      return left;
    };
  };

  const pow = binary(unary, ['^']);
  const mul = binary(pow, ['*', '/', '%']);
  const add = binary(mul, ['+', '-']);

  const cmp = (level: number): CoreCalcNode => {
    const left = add(level);
    if (peek().type !== 'op' || !COMPARISONS.includes(peek().text)) return left;
    const op = peek().text === '!=' ? '<>' : peek().text;
    at++;
    return node('o', op, left, add(level));
  };

  const not = (level: number): CoreCalcNode => {
    if (!isWord('NOT')) return cmp(level);
    at++;
    return node('!', not(deeper(level)));
  };

  const and = (level: number): CoreCalcNode => {
    let left = not(level);
    while (isWord('AND')) {
      at++;
      left = node('&', left, not(level));
    }
    return left;
  };

  function or(level: number): CoreCalcNode {
    let left = and(level);
    while (isWord('OR')) {
      at++;
      left = node('|', left, and(level));
    }
    return left;
  }

  try {
    if (peek().type === 'end') throw new ParseFailure('syntax', 0);
    const ast = or(0);
    if (peek().type !== 'end') throw new ParseFailure('syntax', peek().pos);
    return { ok: true, ast, refs };
  } catch (error) {
    if (error instanceof ParseFailure) {
      return { ok: false, code: error.code, pos: error.pos, name: error.name };
    }
    throw error;
  }
}

/** What was computed for a calculated column. */
export interface CalcResult {
  /** The plan's signature the result belongs to. */
  signature: string;
  field: string;
  type: Col['type'];
  /** Keys per row (text, or numbers with NaN for blank or failed rows); null with a `marker`. */
  data: Float64Array | Array<string | null> | PackedText | null;
  /** Per row the code of its error, when any row has one. */
  codes: Uint8Array | null;
  /** Set when the whole column cannot be computed: what every cell shows. */
  marker: string | null;
  /** An issue found while computing (integers beyond 2^53 in a column the formula reads). */
  runtime: FormulaIssueCode | null;
  /** Characters of text the result holds (counted against the grid's bound for calculated text). */
  chars: number;
}

/** The value of a row of a calculated column, as the grid's cells, copies and exports read it. */
export function calcValue(result: CalcResult, index: number): unknown {
  if (result.marker !== null || result.data === null) return result.marker;
  if (result.codes !== null && result.codes[index] !== 0) return ROW_MARKERS[result.codes[index]];
  if (result.data instanceof PackedText) return result.data.get(index);
  const value = result.data[index];
  if (result.type === 'text') return value;
  if (value !== value) return null;
  return result.type === 'boolean' ? value === 1 : value;
}

const interned = new Map<string, number>();

/** A short stand-in for a long signature, so that signatures of signatures stay short. */
function intern(text: string): string {
  let id = interned.get(text);
  if (id === undefined) {
    if (interned.size >= 20_000) interned.clear();
    id = interned.size + 1;
    interned.set(text, id);
  }
  return `#${id}`;
}

/** One calculated column, ready for the pipeline. */
export interface CalcColumn {
  col: Col;
  /** Null when the column cannot be computed; `issue` says why. */
  ast: CoreCalcNode | null;
  /** The columns the formula reads, in the order of the tree's reference indices. */
  deps: Col[];
  issue: { code: FormulaIssueCode; position?: number; name?: string } | null;
  /** Changes whenever the result could: the formula, the type, what it reads. */
  signature: string;
  /** What the formula can cost (internal/formula-cost.ts); null without a tree. */
  shape: FormulaShape | null;
}

/** The shape of a parsed formula, for the estimate of what it costs. `refs` are its column ids. */
export function formulaShape(ast: CoreCalcNode, refs: readonly string[]): FormulaShape {
  const shape = (node: CoreCalcNode): FormulaShape => {
    switch (node[0]) {
      case 'n':
        return formulaNumber(node[1] as number);
      case 'b':
        return { kind: 'fixed', args: [] };
      case 's':
        return formulaText(String(node[1]));
      case 'r':
        return { kind: 'ref', ref: refs[node[1] as number], args: [] };
      case 'f':
        return formulaCall(node[1] as string, (node[2] as CoreCalcNode[]).map(shape));
      case 'o':
        return formulaOperator(node[1] as string, [
          shape(node[2] as CoreCalcNode),
          shape(node[3] as CoreCalcNode),
        ]);
      case '&':
      case '|':
        return {
          kind: 'scalar',
          args: [shape(node[1] as CoreCalcNode), shape(node[2] as CoreCalcNode)],
        };
      default:
        // Unary minus and plus, NOT.
        return { kind: 'scalar', args: [shape(node[1] as CoreCalcNode)] };
    }
  };
  return shape(ast);
}

/** What the calculated columns of a plan would cost, and what the bounds of the grid say. */
export interface FormulaJudgement {
  /** The columns that have a tree, in plan order; `costs` and `verdicts` are in step with it. */
  entries: CalcColumn[];
  costs: FormulaColumnCost[];
  verdicts: FormulaVerdict[];
}

/**
 * Hold a plan against the bounds of the grid (internal/formula-cost.ts) for `rows` rows. This is
 * arithmetic on the shapes of the formulas and on how long the text is that they read:
 * `measured` gives, for the field of a text column of the data, the longest value, the lengths
 * of all values added up and whether all of it is plain, or nothing when that is not known (the
 * column then counts as numbers do). No row is read here, so the answer for a million rows
 * takes as long as the answer for ten.
 */
export function judgeFormulas(
  plan: readonly CalcColumn[],
  rows: number,
  measured: (field: string) => FormulaSize | null | undefined,
): FormulaJudgement {
  const scalar = scalarSize(rows);
  const one = scalarSize(1);
  // What each calculated column holds: over all rows, and in one row of the longest values.
  const sizes = new Map<string, FormulaSize>();
  const longest = new Map<string, FormulaSize>();
  const entries: CalcColumn[] = [];
  const costs: FormulaColumnCost[] = [];
  const cols = new Map<string, Col>();
  const read = (ref: string): FormulaSize | null => {
    const dep = cols.get(ref);
    return (dep && dep.type === 'text' && measured(dep.field)) || null;
  };
  const sizeOf = (ref: string): FormulaSize => sizes.get(ref) ?? read(ref) ?? scalar;
  const longestOf = (ref: string): FormulaSize => {
    const known = longest.get(ref);
    if (known) return known;
    const size = read(ref);
    return size ? { longest: size.longest, total: size.longest, plain: size.plain } : one;
  };
  // Columns with the same formula have the same shape, and the same work.
  const works = new Map<FormulaShape, [FormulaWork, FormulaWork]>();
  for (const entry of plan) {
    if (!entry.shape || !entry.ast) continue;
    for (const dep of entry.deps) cols.set(dep.id, dep);
    let known = works.get(entry.shape);
    if (!known) {
      known = [formulaWork(entry.shape, rows, sizeOf), formulaWork(entry.shape, 1, longestOf)];
      works.set(entry.shape, known);
    }
    const [work, row] = known;
    const text = entry.col.type === 'text';
    // A column that stores numbers reads as a number wherever it is read.
    sizes.set(entry.col.id, text ? work : scalar);
    longest.set(entry.col.id, text ? row : one);
    const reads: number[] = [];
    for (const dep of entry.deps) {
      const at = entries.findIndex((other) => other.col.id === dep.id);
      if (at >= 0) reads.push(at);
    }
    entries.push(entry);
    costs.push(formulaColumnCost(work, row, rows, text, reads));
  }
  return { entries, costs, verdicts: formulaBudget(costs) };
}

/**
 * The calculated columns in an order in which each comes after the ones it reads. Unknown
 * references, cycles, chains that are too long and columns that read a column in error are
 * planned with an issue instead of a tree.
 */
export function planFormulas(columns: readonly Col[]): CalcColumn[] {
  const byId = new Map<string, Col>();
  for (const col of columns) if (!col.special) byId.set(col.id, col);
  const plans = new Map<string, CalcColumn>();
  const refsOf = new Map<string, string[]>();
  const parsedByText = new Map<string, ParsedFormula>();
  const shapeByText = new Map<string, FormulaShape>();
  for (const col of columns) {
    if (typeof col.formula !== 'string') continue;
    const plan: CalcColumn = { col, ast: null, deps: [], issue: null, signature: '', shape: null };
    plans.set(col.id, plan);
    if (plans.size > MAX_FORMULA_COLUMNS) {
      plan.issue = { code: 'too-many' };
      continue;
    }
    // Columns with the same formula text are parsed once (the tree is only read).
    let parsed = parsedByText.get(col.formula);
    if (!parsed) {
      parsed = parseFormula(col.formula);
      parsedByText.set(col.formula, parsed);
    }
    if (!parsed.ok) {
      plan.issue = { code: parsed.code, position: parsed.pos, name: parsed.name };
      continue;
    }
    refsOf.set(col.id, parsed.refs);
    for (const ref of parsed.refs) {
      const dep = byId.get(ref);
      if (!dep) {
        plan.issue = { code: 'unknown-column', name: ref };
        break;
      }
      plan.deps.push(dep);
    }
    if (!plan.issue) {
      plan.ast = parsed.ast;
      let shape = shapeByText.get(col.formula);
      if (!shape) {
        shape = formulaShape(parsed.ast, parsed.refs);
        shapeByText.set(col.formula, shape);
      }
      plan.shape = shape;
    }
  }
  // Depth-first over what each column reads: finds cycles and gives the order.
  const order: CalcColumn[] = [];
  const state = new Map<string, 'open' | 'done'>();
  const depth = new Map<string, number>();
  const fail = (plan: CalcColumn, code: FormulaIssueCode, name?: string) => {
    plan.ast = null;
    plan.shape = null;
    plan.issue = { code, name };
  };
  const visit = (plan: CalcColumn, trail: CalcColumn[]): void => {
    if (state.get(plan.col.id) === 'done') return;
    if (state.get(plan.col.id) === 'open') {
      // Everything from the first visit of this column to here is a cycle.
      const from = trail.indexOf(plan);
      for (const member of trail.slice(from)) fail(member, 'cycle', plan.col.id);
      return;
    }
    state.set(plan.col.id, 'open');
    trail.push(plan);
    let deepest = 0;
    for (const dep of plan.deps) {
      const inner = plans.get(dep.id);
      if (!inner) continue;
      visit(inner, trail);
      deepest = Math.max(deepest, depth.get(dep.id) ?? 0);
    }
    trail.pop();
    state.set(plan.col.id, 'done');
    depth.set(plan.col.id, deepest + 1);
    if (plan.ast) {
      const broken = plan.deps.find((dep) => plans.get(dep.id)?.issue);
      if (broken) fail(plan, 'depends-on-error', broken.id);
      else if (deepest + 1 > MAX_FORMULA_DEPTH) fail(plan, 'too-deep');
    }
    order.push(plan);
  };
  for (const plan of plans.values()) visit(plan, []);
  for (const plan of order) {
    const parts = plan.deps.map(
      (dep) => plans.get(dep.id)?.signature ?? `${dep.type}|${dep.field}`,
    );
    plan.signature = plan.issue
      ? `!${plan.issue.code}`
      : intern(JSON.stringify([plan.col.formula, plan.col.type, plan.col.field, parts]));
  }
  return order;
}
