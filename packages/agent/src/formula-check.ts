/**
 * Reads the formula of a calculated grid column the way `<ae-grid>` reads it, without building
 * anything: a document is refused where the grid would show an error marker in every cell.
 *
 * The grammar and the limits are those of `packages/grid/src/internal/formula.ts` and its
 * tokenizer `expr-lex.ts`; `scripts/agent-artifacts.test.mjs` compares the limits and the
 * functions, and `test/grid-third-wave.test.ts` gives one list of formulas to both and compares
 * the answers. A formula is data in a small fixed language: it is never
 * run as code, here or in the grid.
 *
 * Reading a formula also gives its shape: what `formula-cost.ts`, the grid's own estimate of
 * what a formula costs, needs to know of it. The shape is built the way the grid's
 * `formulaShape` builds it from its tree.
 *
 *   or := and { OR and }        and := not { AND not }       not := NOT not | cmp
 *   cmp := add [ (= <> != < <= > >=) add ]                   add := mul { (+ -) mul }
 *   mul := pow { (* / %) pow }  pow := unary { ^ unary }     unary := (- +) unary | primary
 *   primary := number | "text" | [column] | TRUE | FALSE | NAME ( args ) | ( or )
 */

import type { FormulaShape } from './formula-cost.js';

export const MAX_FORMULA_LENGTH = 1000;
/** Values, operators and calls of one formula. */
export const MAX_FORMULA_PARTS = 500;
/** Parentheses, calls, signs and NOT inside one another. */
export const MAX_FORMULA_NESTING = 48;
export const MAX_FORMULA_ARGUMENTS = 50;

/** Least and most arguments of every function. */
const FUNCTIONS = new Map<string, readonly [number, number]>([
  ['ROUND', [1, 2]],
  ['FLOOR', [1, 1]],
  ['CEIL', [1, 1]],
  ['ABS', [1, 1]],
  ['MIN', [1, MAX_FORMULA_ARGUMENTS]],
  ['MAX', [1, MAX_FORMULA_ARGUMENTS]],
  ['IF', [2, 3]],
  ['COALESCE', [1, MAX_FORMULA_ARGUMENTS]],
  ['LEN', [1, 1]],
  ['LOWER', [1, 1]],
  ['UPPER', [1, 1]],
  ['TRIM', [1, 1]],
  ['CONCAT', [1, MAX_FORMULA_ARGUMENTS]],
  ['LEFT', [1, 2]],
  ['RIGHT', [1, 2]],
  ['MID', [3, 3]],
  ['YEAR', [1, 1]],
  ['MONTH', [1, 1]],
  ['DAY', [1, 1]],
  ['DATEDIFF', [2, 3]],
  ['ISBLANK', [1, 1]],
]);

const COMPARISONS = ['=', '<>', '!=', '<', '<=', '>', '>='];

interface Token {
  type: 'num' | 'str' | 'ref' | 'word' | 'op' | 'end';
  text: string;
  pos: number;
}

const DIGIT = /[0-9]/;
const WORD_START = /[\p{L}_]/u;
const WORD_PART = /[\p{L}\p{N}_.]/u;
const TWO_CHAR = ['!=', '<>', '<=', '>='];
const ONE_CHAR = '()+-*/%^=<>,';

/** One pass over the text, with no regular expression that can backtrack over it. */
function lex(input: string): Token[] | number {
  const out: Token[] = [];
  const n = input.length;
  let i = 0;
  while (i < n) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\u00a0') {
      i++;
      continue;
    }
    const pos = i;
    if (DIGIT.test(ch) || (ch === '.' && i + 1 < n && DIGIT.test(input[i + 1]))) {
      while (i < n && DIGIT.test(input[i])) i++;
      if (input[i] === '.') {
        i++;
        while (i < n && DIGIT.test(input[i])) i++;
      }
      if (input[i] === 'e' || input[i] === 'E') {
        let j = i + 1;
        if (input[j] === '+' || input[j] === '-') j++;
        if (j < n && DIGIT.test(input[j])) {
          while (j < n && DIGIT.test(input[j])) j++;
          i = j;
        }
      }
      out.push({ type: 'num', text: input.slice(pos, i), pos });
      continue;
    }
    if (ch === '"' || ch === "'") {
      let text = '';
      i++;
      let closed = false;
      while (i < n) {
        if (input[i] === ch) {
          // A doubled quote stands for the quote itself.
          if (input[i + 1] === ch) {
            text += ch;
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        text += input[i++];
      }
      if (!closed) return pos;
      out.push({ type: 'str', text, pos });
      continue;
    }
    if (ch === '[') {
      const close = input.indexOf(']', i + 1);
      if (close < 0) return pos;
      out.push({ type: 'ref', text: input.slice(i + 1, close).trim(), pos });
      i = close + 1;
      continue;
    }
    if (WORD_START.test(ch)) {
      i++;
      while (i < n && WORD_PART.test(input[i])) i++;
      out.push({ type: 'word', text: input.slice(pos, i), pos });
      continue;
    }
    const two = input.slice(i, i + 2);
    if (TWO_CHAR.includes(two)) {
      out.push({ type: 'op', text: two, pos });
      i += 2;
      continue;
    }
    if (ONE_CHAR.includes(ch)) {
      out.push({ type: 'op', text: ch, pos });
      i++;
      continue;
    }
    return pos;
  }
  out.push({ type: 'end', text: '', pos: n });
  return out;
}

/**
 * What is wrong with a formula. `syntax`: it cannot be read. `unknown-function`: it calls a
 * function the language does not have, or uses a bare word. `arguments`: a function has too few
 * or too many arguments. `too-long`, `too-complex`: over one of the limits.
 */
export type FormulaProblem =
  | 'syntax'
  | 'unknown-function'
  | 'arguments'
  | 'too-long'
  | 'too-complex';

/** How the grid's estimate counts a function: by what it makes of the text it reads. */
const SAME_LENGTH = new Set(['TRIM', 'LEFT', 'RIGHT', 'MID']);
const CASES = new Set(['UPPER', 'LOWER']);
const PICKS = new Set(['IF', 'COALESCE', 'MIN', 'MAX']);
const DATES = new Set(['YEAR', 'MONTH', 'DAY', 'DATEDIFF']);

export type FormulaCheck =
  | { ok: true; refs: string[]; shape: FormulaShape }
  | { ok: false; problem: FormulaProblem; position: number; name?: string };

class Failure {
  constructor(
    readonly problem: FormulaProblem,
    readonly position: number,
    readonly name?: string,
  ) {}
}

/** Reads a formula. `refs` are the column ids it names in brackets, each once. */
export function checkFormula(text: string): FormulaCheck {
  if (text.length > MAX_FORMULA_LENGTH) return { ok: false, problem: 'too-long', position: 0 };
  const tokens = lex(text);
  if (!Array.isArray(tokens)) return { ok: false, problem: 'syntax', position: tokens };
  const refs: string[] = [];
  // Every rule below leaves the shape of what it read on this stack.
  const shapes: FormulaShape[] = [];
  const fold = (kind: FormulaShape['kind'], count: number): void => {
    shapes.push({ kind, args: shapes.splice(shapes.length - count, count) });
  };
  let at = 0;
  let parts = 0;
  const peek = (): Token => tokens[at];
  const isOp = (op: string) => peek().type === 'op' && peek().text === op;
  const isWord = (word: string) => peek().type === 'word' && peek().text.toUpperCase() === word;
  const part = (): void => {
    if (++parts > MAX_FORMULA_PARTS) throw new Failure('too-complex', peek().pos);
  };
  const deeper = (level: number): number => {
    if (level >= MAX_FORMULA_NESTING) throw new Failure('too-complex', peek().pos);
    return level + 1;
  };

  const primary = (level: number): void => {
    const token = peek();
    if (token.type === 'num' || token.type === 'str') {
      at++;
      shapes.push(
        token.type === 'str'
          ? { kind: 'fixed', length: token.text.length, args: [] }
          : { kind: 'fixed', args: [] },
      );
      return part();
    }
    if (token.type === 'ref') {
      at++;
      if (token.text === '') throw new Failure('syntax', token.pos);
      if (!refs.includes(token.text)) refs.push(token.text);
      shapes.push({ kind: 'ref', ref: token.text, args: [] });
      return part();
    }
    if (token.type === 'word') {
      const name = token.text.toUpperCase();
      at++;
      if (!isOp('(')) {
        if (name === 'TRUE' || name === 'FALSE') {
          shapes.push({ kind: 'fixed', args: [] });
          return part();
        }
        // A bare word is neither a column (those are in brackets) nor a function call.
        throw new Failure(FUNCTIONS.has(name) ? 'syntax' : 'unknown-function', token.pos, name);
      }
      const limits = FUNCTIONS.get(name);
      if (!limits) throw new Failure('unknown-function', token.pos, token.text);
      at++;
      let count = 0;
      if (!isOp(')')) {
        for (;;) {
          if (count >= MAX_FORMULA_ARGUMENTS) throw new Failure('arguments', peek().pos, name);
          or(deeper(level));
          count++;
          if (!isOp(',')) break;
          at++;
        }
      }
      if (!isOp(')')) throw new Failure('syntax', peek().pos);
      at++;
      if (count < limits[0] || count > limits[1]) throw new Failure('arguments', token.pos, name);
      fold(
        name === 'CONCAT'
          ? 'concat'
          : SAME_LENGTH.has(name)
            ? 'same'
            : CASES.has(name)
              ? 'case'
              : PICKS.has(name)
                ? 'pick'
                : DATES.has(name)
                  ? 'date'
                  : 'scalar',
        count,
      );
      return part();
    }
    if (isOp('(')) {
      at++;
      or(deeper(level));
      if (!isOp(')')) throw new Failure('syntax', peek().pos);
      at++;
      return;
    }
    throw new Failure('syntax', token.pos);
  };

  const unary = (level: number): void => {
    if (isOp('-') || isOp('+')) {
      at++;
      unary(deeper(level));
      fold('scalar', 1);
      return part();
    }
    primary(level);
  };

  const binary =
    (next: (level: number) => void, ops: readonly string[]) =>
    (level: number): void => {
      next(level);
      while (peek().type === 'op' && ops.includes(peek().text)) {
        at++;
        next(level);
        fold('scalar', 2);
        part();
      }
    };
  const pow = binary(unary, ['^']);
  const mul = binary(pow, ['*', '/', '%']);
  const add = binary(mul, ['+', '-']);

  const cmp = (level: number): void => {
    add(level);
    if (peek().type !== 'op' || !COMPARISONS.includes(peek().text)) return;
    at++;
    add(level);
    fold('scalar', 2);
    part();
  };

  const not = (level: number): void => {
    if (!isWord('NOT')) return cmp(level);
    at++;
    not(deeper(level));
    fold('scalar', 1);
    part();
  };

  const and = (level: number): void => {
    not(level);
    while (isWord('AND')) {
      at++;
      not(level);
      fold('scalar', 2);
      part();
    }
  };

  function or(level: number): void {
    and(level);
    while (isWord('OR')) {
      at++;
      and(level);
      fold('scalar', 2);
      part();
    }
  }

  try {
    if (peek().type === 'end') throw new Failure('syntax', 0);
    or(0);
    if (peek().type !== 'end') throw new Failure('syntax', peek().pos);
    return { ok: true, refs, shape: shapes[0] };
  } catch (error) {
    if (error instanceof Failure) {
      return { ok: false, problem: error.problem, position: error.position, name: error.name };
    }
    throw error;
  }
}

/** The issue a formula that cannot be used gets: its code and what to tell the author. */
export function formulaIssue(check: Extract<FormulaCheck, { ok: false }>): {
  code: 'invalid-property' | 'limit-exceeded';
  message: string;
} {
  const place = ` (at character ${check.position + 1})`;
  if (check.problem === 'too-complex' || check.problem === 'too-long') {
    return {
      code: 'limit-exceeded',
      message: `A formula has at most ${MAX_FORMULA_LENGTH} characters and ${MAX_FORMULA_PARTS} values, operators and calls, nested at most ${MAX_FORMULA_NESTING} deep.`,
    };
  }
  if (check.problem === 'arguments') {
    return {
      code: 'invalid-property',
      message: `${check.name ?? 'A function'} has too few or too many arguments${place}; a function takes at most ${MAX_FORMULA_ARGUMENTS}.`,
    };
  }
  if (check.problem === 'unknown-function') {
    return {
      code: 'invalid-property',
      message: `The formula uses a name that is not a function of the formula language${place}. Columns are written in brackets: [columnId].`,
    };
  }
  return { code: 'invalid-property', message: `The formula cannot be read${place}.` };
}
