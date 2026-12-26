/**
 * Screens a regular expression that arrives as data, before a component compiles and runs it.
 *
 * This is the screen `<ae-grid>` applies to `editor.pattern` (packages/grid/src/internal/
 * edit-spec.ts), with further refusals, so a pattern accepted here is one the grid keeps. The
 * agent package cannot import the grid, which is an optional peer; `test/grid.test.ts` checks
 * the two against each other.
 */

const MAX_PATTERN = 256;
/** Combinations of repetition lengths and alternatives a pattern may have. */
const MAX_PATTERN_WAYS = 2 ** 20;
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

function compiles(source: string): boolean {
  for (const flags of ['u', '']) {
    try {
      new RegExp(`^(?:${source})$`, flags);
      return true;
    } catch {
      // Hand-written patterns often contain identity escapes the unicode flag refuses.
    }
  }
  return false;
}

/**
 * Whether a pattern is a valid regular expression that can be matched in bounded time.
 *
 * A backtracking matcher can try every combination of the lengths its optional and repeated
 * parts may take, so the check multiplies those choices and refuses a pattern whose product
 * exceeds about a million: a part that may repeat counts once per length it can take (`a?` 2,
 * `\d{1,3}` 3), an open-ended or wide one (`+`, `*`, `{2,}`) as 64, a group once per
 * alternative. Refused outright: a repeated group that contains a repetition of variable length
 * or an alternation (`(a+)+`, `(a|ab)*`), backreferences, lookarounds and named groups,
 * patterns longer than 256 characters, and patterns that do not compile.
 */
export function isSafePattern(source: string): boolean {
  if (source.length === 0 || source.length > MAX_PATTERN || !compiles(source)) return false;

  /** Per open group: does it contain something of variable length, and how many alternatives? */
  const groups: Array<{ variable: boolean; alternatives: number }> = [
    { variable: false, alternatives: 1 },
  ];
  let ways = 1;
  let i = 0;
  const top = () => groups[groups.length - 1];
  const afterAtom = (groupVariable: boolean | null): boolean => {
    const quantifier = quantifierAt(source, i);
    if (!quantifier) {
      if (groupVariable) top().variable = true;
      return true;
    }
    i += quantifier.length;
    if (groupVariable && quantifier.max > 1) return false;
    const lengths = quantifier.max - quantifier.min + 1;
    ways *= lengths > WIDE_REPETITION ? WIDE_REPETITION : lengths;
    if (quantifier.min !== quantifier.max || groupVariable) top().variable = true;
    return ways <= MAX_PATTERN_WAYS;
  };

  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      const next = source[i + 1];
      if (next === undefined) return false;
      if ((next >= '1' && next <= '9') || next === 'k') return false;
      i += 2;
      // \p{..} and \u{..}: skip the braced argument so it is not read as a quantifier.
      if ((next === 'p' || next === 'P' || next === 'u') && source[i] === '{') {
        const close = source.indexOf('}', i);
        if (close < 0) return false;
        i = close + 1;
      }
      if (!afterAtom(null)) return false;
    } else if (ch === '[') {
      i += 1;
      while (i < source.length && source[i] !== ']') i += source[i] === '\\' ? 2 : 1;
      if (i >= source.length) return false;
      i += 1;
      if (!afterAtom(null)) return false;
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
      if (!afterAtom(group.variable)) return false;
    } else if (ch === '|') {
      top().variable = true;
      top().alternatives += 1;
      i += 1;
    } else if (ch === '*' || ch === '+' || ch === '?') {
      return false;
    } else {
      i += 1;
      if (!afterAtom(null)) return false;
    }
  }
  return groups.length === 1 && ways * groups[0].alternatives <= MAX_PATTERN_WAYS;
}
