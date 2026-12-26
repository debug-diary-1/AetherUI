/**
 * Screens a regular expression that arrives as data, before a component compiles and runs it.
 *
 * A pattern passes when it compiles in unicode mode and its matching work on short text is
 * bounded by one of two estimates: the count of this file (`withinCount`), or the closer
 * analysis of `pattern-cost.ts`, which knows when the next character decides a choice. Each
 * is a sufficient condition on its own.
 *
 * Where the pattern goes adds a condition:
 * - `'grid'`: `<ae-grid>` applies a screen of its own to `editor.pattern`
 *   (packages/grid/src/internal/edit-spec.ts) and ignores a pattern that fails it. `gridKeeps`
 *   is that screen, so a pattern accepted here is one the grid keeps. The agent package cannot
 *   import the grid, which is an optional peer; `test/grid.test.ts` checks the two against
 *   each other.
 * - `'input'`: a browser compiles the `pattern` of an input with the `v` flag. A pattern that
 *   is not valid that way (`[\w.-]`: there a hyphen in a class is written `\-`) is ignored by
 *   the browser and never runs, so it is not refused here. A class that holds `&&` or `--`
 *   is: the `v` flag reads them as set operations, so the class can have other members than
 *   the estimates assume.
 *
 * The count of this file is stricter than the grid's in four ways:
 * - The budget for combinations is 2^15 where the grid allows 2^20: two open-ended repetitions
 *   that can trade characters with what follows them, not four. A repetition whose end is
 *   forced (see `withinCount`) does not count while nothing before it is ambiguous, so
 *   `\w+@\w+\.\w+` passes.
 * - The pattern must compile in unicode mode. Without the `u` flag `\u{1,}` means "one or more
 *   u" and `a{,5}` is literal text, so a scanner that reads braces as escape arguments or skips
 *   them misses the repetition: `(\u{1,})+$` would pass and backtrack exponentially.
 * - A brace that is not a quantifier this scanner understands is refused, never skipped
 *   (`a{0,1234567}` has more digits than it reads).
 * - Lookarounds, named groups and group modifiers are refused.
 */
import { patternCost } from './pattern-cost.js';

const MAX_PATTERN = 256;
/** Combinations of repetition lengths and alternatives a pattern may have. */
const MAX_PATTERN_WAYS = 2 ** 15;
/** The grid's own budget, counted its way: every repetition, forced or not. */
const MAX_GRID_PATTERN_WAYS = 2 ** 20;
/** What an open-ended or wide repetition counts as: text checked against a pattern is short. */
const WIDE_REPETITION = 64;
const MAX_GROUP_DEPTH = 16;

interface Quantifier {
  min: number;
  max: number;
  length: number;
}

function quantifierAt(source: string, at: number): Quantifier | null {
  const ch = source[at];
  let quantifier: Quantifier | null = null;
  if (ch === '*') quantifier = { min: 0, max: Infinity, length: 1 };
  else if (ch === '+') quantifier = { min: 1, max: Infinity, length: 1 };
  else if (ch === '?') quantifier = { min: 0, max: 1, length: 1 };
  else if (ch === '{') {
    const match = /^\{(\d{1,6})(,(\d{0,6}))?\}/.exec(source.slice(at, at + 16));
    if (!match) return null;
    const min = Number(match[1]);
    const max = match[2] === undefined ? min : match[3] === '' ? Infinity : Number(match[3]);
    quantifier = { min, max, length: match[0].length };
  }
  // A trailing "?" makes the quantifier lazy; it repeats just the same.
  if (quantifier && source[at + quantifier.length] === '?') quantifier.length += 1;
  return quantifier;
}

/** Unicode mode only: there every brace is a quantifier or an escape argument, as scanned below. */
function compiles(source: string): boolean {
  try {
    new RegExp(`^(?:${source})$`, 'u');
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a class holds "&&" or "--". The `v` flag reads them as set operations and the `u`
 * flag as characters, so the two flags can give one class different members.
 */
function hasSetOperation(source: string): boolean {
  let inClass = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '\\') i += 1;
    else if (!inClass) inClass = ch === '[';
    else if (ch === ']') inClass = false;
    else if (source.startsWith('&&', i) || source.startsWith('--', i)) return true;
  }
  return false;
}

/** Characters that are syntax outside a class in unicode mode; any other is itself. */
const SYNTAX = new Set('\\^$.*+?()[]{}|/');

/**
 * The literal character a pattern requires at `at`, if that is what stands there: a plain
 * character or an escaped syntax character, not made optional by a quantifier.
 */
function mandatoryLiteralAt(source: string, at: number): string | undefined {
  let literal: string;
  let end: number;
  if (source[at] === '\\') {
    literal = source[at + 1];
    if (literal === undefined || !SYNTAX.has(literal)) return undefined;
    end = at + 2;
  } else {
    const point = source.codePointAt(at);
    if (point === undefined) return undefined;
    literal = String.fromCodePoint(point);
    if (SYNTAX.has(literal)) return undefined;
    end = at + literal.length;
  }
  const quantifier = quantifierAt(source, end);
  if (source[end] === '{' && !quantifier) return undefined;
  return quantifier && quantifier.min === 0 ? undefined : literal;
}

/**
 * Whether a repetition of `atom` must end where the text has `literal`: true when the atom
 * cannot match that character, so giving one back never lets the literal match instead.
 */
function endsAt(atom: string, literal: string): boolean {
  try {
    return !new RegExp(`^${atom}$`, 'u').test(literal);
  } catch {
    return false;
  }
}

/**
 * Whether the count of this file bounds the work of matching a pattern.
 *
 * A backtracking matcher can try every combination of the lengths its optional and repeated
 * parts may take, so the check multiplies those choices and refuses a pattern whose product
 * exceeds 2^15: a part that may repeat counts once per length it can take (`a?` 2,
 * `\d{1,3}` 3), an open-ended or wide one (`+`, `*`, `{2,}`) as 64, a group once per
 * alternative. That is two open-ended repetitions and three optional parts; text is at most
 * 256 characters, so the slowest accepted pattern takes a few milliseconds to fail.
 *
 * A repetition is not counted when its end is forced and nothing before it was counted: it
 * repeats one character matcher and is followed by a required literal that the matcher cannot
 * match, as each `\w+` in `\w+@\w+\.\w+`. Giving characters back can then never produce
 * another match, and the matcher runs through such a part once.
 *
 * Refused outright: a repeated group that contains a repetition of variable length
 * or an alternation (`(a+)+`, `(a|ab)*`), backreferences, lookarounds and named groups,
 * repetition counts of more than six digits, patterns longer than 256 characters, and patterns
 * that do not compile in unicode mode.
 */
function withinCount(source: string): boolean {
  /** Per open group: does it contain something of variable length, and how many alternatives? */
  const groups: Array<{ variable: boolean; alternatives: number }> = [
    { variable: false, alternatives: 1 },
  ];
  let ways = 1;
  let gridWays = 1;
  let i = 0;
  const top = () => groups[groups.length - 1];
  /** `atomStart` is where a single character matcher began; it is absent after a group. */
  const afterAtom = (groupVariable: boolean | null, atomStart?: number): boolean => {
    const atomEnd = i;
    const quantifier = quantifierAt(source, i);
    if (!quantifier) {
      // A brace here is a quantifier this scanner cannot read: refuse it instead of skipping it.
      if (source[i] === '{') return false;
      if (groupVariable) top().variable = true;
      return true;
    }
    i += quantifier.length;
    if (groupVariable && quantifier.max > 1) return false;
    const lengths = quantifier.max - quantifier.min + 1;
    const counted = lengths > WIDE_REPETITION ? WIDE_REPETITION : lengths;
    gridWays *= counted;
    const literal =
      atomStart !== undefined && ways === 1 && groups.length === 1 && counted > 1
        ? mandatoryLiteralAt(source, i)
        : undefined;
    const forced = literal !== undefined && endsAt(source.slice(atomStart, atomEnd), literal);
    if (!forced) ways *= counted;
    if (quantifier.min !== quantifier.max || groupVariable) top().variable = true;
    return ways <= MAX_PATTERN_WAYS && gridWays <= MAX_GRID_PATTERN_WAYS;
  };

  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      const next = source[i + 1];
      if (next === undefined) return false;
      if ((next >= '1' && next <= '9') || next === 'k') return false;
      const start = i;
      i += 2;
      // \p{..} and \u{..}: skip the braced argument so it is not read as a quantifier.
      if ((next === 'p' || next === 'P' || next === 'u') && source[i] === '{') {
        const close = source.indexOf('}', i);
        if (close < 0) return false;
        i = close + 1;
      }
      if (!afterAtom(null, start)) return false;
    } else if (ch === '[') {
      const start = i;
      i += 1;
      while (i < source.length && source[i] !== ']') i += source[i] === '\\' ? 2 : 1;
      if (i >= source.length) return false;
      i += 1;
      if (!afterAtom(null, start)) return false;
    } else if (ch === '(') {
      i += 1;
      if (source[i] === '?') {
        // Only non-capturing groups: no lookarounds, no named groups.
        if (source[i + 1] !== ':') return false;
        i += 2;
      }
      groups.push({ variable: false, alternatives: 1 });
      if (groups.length > MAX_GROUP_DEPTH) return false;
    } else if (ch === ')') {
      if (groups.length < 2) return false;
      i += 1;
      const group = groups.pop() as { variable: boolean; alternatives: number };
      ways *= group.alternatives;
      gridWays *= group.alternatives;
      if (!afterAtom(group.variable)) return false;
    } else if (ch === '|') {
      top().variable = true;
      top().alternatives += 1;
      i += 1;
    } else if (ch === '*' || ch === '+' || ch === '?' || ch === '{' || ch === '}') {
      // A quantifier with nothing to repeat, or a stray brace: not valid in unicode mode.
      return false;
    } else {
      // A whole character: a quantifier after a surrogate pair repeats the pair.
      const start = i;
      i += (source.codePointAt(i) as number) > 0xffff ? 2 : 1;
      if (!afterAtom(null, start)) return false;
    }
  }
  return (
    groups.length === 1 &&
    ways * groups[0].alternatives <= MAX_PATTERN_WAYS &&
    gridWays * groups[0].alternatives <= MAX_GRID_PATTERN_WAYS
  );
}

// ---------------------------------------------------------------- the grid's own screen

interface GridQuantifier {
  min: number;
  max: number;
  length: number;
}

/** As in the grid: null when there is no quantifier, `false` for a brace that is not one. */
function gridQuantifierAt(source: string, at: number): GridQuantifier | null | false {
  const ch = source[at];
  let quantifier: GridQuantifier | null = null;
  if (ch === '*') quantifier = { min: 0, max: Infinity, length: 1 };
  else if (ch === '+') quantifier = { min: 1, max: Infinity, length: 1 };
  else if (ch === '?') quantifier = { min: 0, max: 1, length: 1 };
  else if (ch === '{') {
    const match = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(at, at + MAX_PATTERN + 8));
    if (!match) return false;
    const count = (digits: string) => (digits.length > 9 ? Infinity : Number(digits));
    const min = count(match[1]);
    const max = match[2] === undefined ? min : match[3] === '' ? Infinity : count(match[3]);
    quantifier = { min, max, length: match[0].length };
  }
  if (quantifier && source[at + quantifier.length] === '?') quantifier.length += 1;
  return quantifier;
}

/**
 * The simple count `<ae-grid>` applies to `editor.pattern`, statement for statement: a product
 * of the lengths every repetition can take and of the alternatives, at most 2^20, and no
 * repeated group whose content has a variable length or an alternation.
 */
function gridKeeps(source: string): boolean {
  if (source.length > MAX_PATTERN) return false;
  const groups: Array<{ variable: boolean; alternatives: number }> = [
    { variable: false, alternatives: 1 },
  ];
  let ways = 1;
  let i = 0;
  const n = source.length;
  const top = () => groups[groups.length - 1];
  const afterAtom = (groupVariable: boolean | null): boolean => {
    const quantifier = gridQuantifierAt(source, i);
    if (quantifier === false) return false;
    if (!quantifier) {
      if (groupVariable) top().variable = true;
      return true;
    }
    i += quantifier.length;
    if (gridQuantifierAt(source, i) !== null) return false;
    if (groupVariable && quantifier.max > 1) return false;
    const lengths = quantifier.max - quantifier.min + 1;
    ways *= lengths > WIDE_REPETITION ? WIDE_REPETITION : lengths;
    if (quantifier.min !== quantifier.max || groupVariable) top().variable = true;
    return ways <= MAX_GRID_PATTERN_WAYS;
  };
  while (i < n) {
    const ch = source[i];
    if (ch === '\\') {
      const next = source[i + 1];
      if (next === undefined) return false;
      if ((next >= '1' && next <= '9') || next === 'k') return false;
      i += 2;
      if ((next === 'p' || next === 'P' || next === 'u') && source[i] === '{') {
        const argument = (next === 'u' ? /^\{[0-9A-Fa-f]{1,6}\}/ : /^\{[A-Za-z0-9_=]{1,64}\}/).exec(
          source.slice(i, i + 68),
        );
        if (!argument) return false;
        i += argument[0].length;
      }
      if (!afterAtom(null)) return false;
    } else if (ch === '[') {
      i += 1;
      while (i < n && source[i] !== ']') i += source[i] === '\\' ? 2 : 1;
      if (i >= n) return false;
      i += 1;
      if (!afterAtom(null)) return false;
    } else if (ch === '(') {
      i += 1;
      if (source[i] === '?') {
        const head = /^\?(?::|<[A-Za-z_$][\w$]*>)/.exec(source.slice(i, i + 64));
        if (!head) return false;
        i += head[0].length;
      }
      groups.push({ variable: false, alternatives: 1 });
      if (groups.length > 32) return false;
    } else if (ch === ')') {
      if (groups.length < 2) return false;
      i += 1;
      const group = groups.pop() as { variable: boolean; alternatives: number };
      ways *= group.alternatives;
      if (!afterAtom(group.variable)) return false;
    } else if (ch === '|') {
      top().variable = true;
      top().alternatives += 1;
      i += 1;
    } else if (ch === '*' || ch === '+' || ch === '?' || ch === '{' || ch === '}' || ch === ']') {
      return false;
    } else {
      i += 1;
      if (!afterAtom(null)) return false;
    }
  }
  return groups.length === 1 && ways * groups[0].alternatives <= MAX_GRID_PATTERN_WAYS;
}

// ---------------------------------------------------------------- the screen

/** Where a pattern is used, which decides what else it has to satisfy. */
export type PatternUse = 'any' | 'grid' | 'input';

/**
 * Why a pattern is refused, or `'ok'`: `'invalid'` when it is empty, too long or not a regular
 * expression in unicode mode; `'browser'` when a browser could read one of its classes
 * differently from this screen; `'slow'` when its matching work is not bounded.
 */
export function screenPattern(
  source: string,
  use: PatternUse = 'any',
): 'ok' | 'invalid' | 'browser' | 'slow' {
  if (source.length === 0 || source.length > MAX_PATTERN || !compiles(source)) return 'invalid';
  if (use === 'input' && hasSetOperation(source)) return 'browser';
  // One estimate serves both questions: the closer analysis is the same in the grid.
  const close = patternCost(source) <= MAX_PATTERN_WAYS;
  if (use === 'grid' && !gridKeeps(source) && !close) return 'slow';
  return withinCount(source) || close ? 'ok' : 'slow';
}

/**
 * Whether `<ae-grid>` keeps a pattern for an editor: its simple count passes it, or the closer
 * analysis does. The validator accepts no pattern for an editor that the grid would ignore.
 */
export function gridWouldKeep(source: string): boolean {
  if (source.length === 0 || source.length > MAX_PATTERN || !compiles(source)) return false;
  return gridKeeps(source) || patternCost(source) <= MAX_PATTERN_WAYS;
}

/** Whether a pattern is a valid regular expression that can be matched in bounded time. */
export function isSafePattern(source: string, use: PatternUse = 'any'): boolean {
  return screenPattern(source, use) === 'ok';
}
