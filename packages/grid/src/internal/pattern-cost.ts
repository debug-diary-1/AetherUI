/**
 * A closer estimate of the work a backtracking matcher can do for a regular expression, read
 * the way the `u` flag reads it.
 *
 * The pattern is parsed into a tree. For every place where the matcher has a choice (repeat
 * once more or go on, enter an optional part or skip it, take one alternative or another) the
 * analysis asks whether the next character of the text decides it: whether the characters
 * that can start one way and the characters that can start the other have nothing in common.
 * A choice that is decided this way costs nothing, because the wrong way fails on its first
 * character. A choice that is not decided multiplies the number of ways the matcher may have
 * to try, as in the simpler count that is tried first.
 *
 * A group may repeat when one pass through it has exactly one way to match and cannot match
 * nothing: `(-[a-z0-9]+)*` qualifies, because the hyphen that starts a pass cannot be taken
 * by the letters before it; `(a+)+` does not, because the next `a` may belong to either
 * repetition. A group that repeats a bounded number of times counts its ways to that power.
 *
 * What is not understood (backreferences, lookbehind, named groups, modifiers, a lookahead
 * anywhere but at the start, a class that the `v` flag reads differently) gives no estimate.
 *
 * This file exists twice, word for word: in `packages/agent/src` for the validator of agent
 * documents and in `packages/grid/src/internal` for the grid's editors, which must not depend
 * on each other. `scripts/agent-artifacts.test.mjs` fails when the two differ.
 */

const LAST_CODE_POINT = 0x10ffff;
/** What an open-ended or wide repetition counts as: text checked against a pattern is short. */
const WIDE = 64;
const MAX_DEPTH = 16;
/** Sets no larger than this are compared with a `\p{…}` class one character at a time. */
const MAX_PROBED_SET = 32;
/** Most single-character tests against `\p{…}` classes per pattern; past it, sets are taken to overlap. */
const MAX_PROBES = 2000;

/**
 * A set of characters as sorted, merged ranges of code points (`[from, to, from, to, …]`).
 * `opaque` marks a set that holds a `\p{…}` class: its members are known to the engine only.
 */
interface CharSet {
  readonly ranges: readonly number[];
  readonly opaque: boolean;
  readonly source: string;
}

type Node =
  | { readonly kind: 'char'; readonly set: CharSet }
  | { readonly kind: 'empty' }
  | { readonly kind: 'seq'; readonly items: readonly Node[] }
  | { readonly kind: 'alt'; readonly options: readonly Node[] }
  | { readonly kind: 'rep'; readonly body: Node; readonly min: number; readonly max: number };

const EMPTY: Node = { kind: 'empty' };

function merged(pairs: number[][]): number[] {
  pairs.sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  for (const [from, to] of pairs) {
    const last = out.length - 1;
    if (last > 0 && from <= out[last] + 1) out[last] = Math.max(out[last], to);
    else out.push(from, to);
  }
  return out;
}

function complement(ranges: readonly number[]): number[] {
  const out: number[] = [];
  let next = 0;
  for (let i = 0; i < ranges.length; i += 2) {
    if (ranges[i] > next) out.push(next, ranges[i] - 1);
    next = ranges[i + 1] + 1;
  }
  if (next <= LAST_CODE_POINT) out.push(next, LAST_CODE_POINT);
  return out;
}

function intersects(a: readonly number[], b: readonly number[]): boolean {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i + 1] < b[j]) i += 2;
    else if (b[j + 1] < a[i]) j += 2;
    else return true;
  }
  return false;
}

function sizeOf(ranges: readonly number[]): number {
  let size = 0;
  for (let i = 0; i < ranges.length; i += 2) size += ranges[i + 1] - ranges[i] + 1;
  return size;
}

const DIGIT = [48, 57];
const WORD = [48, 57, 65, 90, 95, 95, 97, 122];
const SPACE = merged(
  [9, 10, 11, 12, 13, 32, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff]
    .map((point) => [point, point])
    .concat([[0x2000, 0x200a]]),
);
const LINE_ENDS = [10, 10, 13, 13, 0x2028, 0x2029];
const CLASS_ESCAPES: Readonly<Record<string, readonly number[]>> = {
  d: DIGIT,
  D: complement(DIGIT),
  w: WORD,
  W: complement(WORD),
  s: SPACE,
  S: complement(SPACE),
};
const CONTROL_ESCAPES: Readonly<Record<string, number>> = { t: 9, n: 10, v: 11, f: 12, r: 13 };
const ANY: CharSet = { ranges: [0, LAST_CODE_POINT], opaque: false, source: '[^]' };

/** Thrown for anything the analysis does not read; the caller turns it into "no estimate". */
class Unread extends Error {}

class Parser {
  private at = 0;
  /** Lookaheads at the very start of the pattern, each checked once before the rest. */
  readonly lookaheads: Node[] = [];

  constructor(private readonly source: string) {}

  parse(): Node {
    while (this.source.startsWith('(?=', this.at) || this.source.startsWith('(?!', this.at)) {
      this.at += 3;
      this.lookaheads.push(this.alternatives(1));
      this.expect(')');
    }
    const node = this.alternatives(0);
    if (this.at < this.source.length) throw new Unread();
    return node;
  }

  private expect(ch: string): void {
    if (this.source[this.at] !== ch) throw new Unread();
    this.at += 1;
  }

  private alternatives(depth: number): Node {
    if (depth > MAX_DEPTH) throw new Unread();
    const options = [this.sequence(depth)];
    while (this.source[this.at] === '|') {
      this.at += 1;
      options.push(this.sequence(depth));
    }
    return options.length === 1 ? options[0] : { kind: 'alt', options };
  }

  private sequence(depth: number): Node {
    const items: Node[] = [];
    while (this.at < this.source.length) {
      const ch = this.source[this.at];
      if (ch === '|' || ch === ')') break;
      items.push(this.quantified(this.atom(depth)));
    }
    return items.length === 1 ? items[0] : items.length === 0 ? EMPTY : { kind: 'seq', items };
  }

  private quantified(body: Node): Node {
    const ch = this.source[this.at];
    let min: number;
    let max: number;
    if (ch === '*') [min, max] = [0, Infinity];
    else if (ch === '+') [min, max] = [1, Infinity];
    else if (ch === '?') [min, max] = [0, 1];
    else if (ch === '{') {
      const match = /^\{(\d{1,6})(,(\d{0,6}))?\}/.exec(this.source.slice(this.at, this.at + 16));
      if (!match) throw new Unread();
      min = Number(match[1]);
      max = match[2] === undefined ? min : match[3] === '' ? Infinity : Number(match[3]);
      this.at += match[0].length - 1;
    } else return body;
    this.at += 1;
    // A trailing "?" makes the quantifier lazy; it tries the same ways in another order.
    if (this.source[this.at] === '?') this.at += 1;
    if (max < min || body.kind === 'empty') throw new Unread();
    return { kind: 'rep', body, min, max };
  }

  private atom(depth: number): Node {
    const start = this.at;
    const ch = this.source[this.at];
    if (ch === '(') {
      this.at += 1;
      if (this.source[this.at] === '?') {
        // Only plain groups: no lookbehind, named group or modifier, no lookahead past the start.
        if (this.source[this.at + 1] !== ':') throw new Unread();
        this.at += 2;
      }
      const inner = this.alternatives(depth + 1);
      this.expect(')');
      return inner;
    }
    if (ch === '[') return { kind: 'char', set: this.characterClass() };
    if (ch === '.') {
      this.at += 1;
      return { kind: 'char', set: { ranges: complement(LINE_ENDS), opaque: false, source: '.' } };
    }
    if (ch === '^' || ch === '$') {
      // The whole pattern is anchored already; read as matching nothing, which allows more ways.
      this.at += 1;
      return EMPTY;
    }
    if (ch === '\\') {
      const next = this.source[this.at + 1];
      if (next === 'b' || next === 'B') {
        this.at += 2;
        return EMPTY;
      }
      const escaped = this.escape(false);
      return {
        kind: 'char',
        set:
          typeof escaped === 'number'
            ? {
                ranges: [escaped, escaped],
                opaque: false,
                source: this.source.slice(start, this.at),
              }
            : escaped,
      };
    }
    if (ch === '*' || ch === '+' || ch === '?' || ch === '{' || ch === '}' || ch === ']') {
      throw new Unread();
    }
    const point = this.source.codePointAt(this.at) as number;
    this.at += point > 0xffff ? 2 : 1;
    return {
      kind: 'char',
      set: { ranges: [point, point], opaque: false, source: this.source.slice(start, this.at) },
    };
  }

  private hex(digits: number): number {
    const text = this.source.slice(this.at, this.at + digits);
    if (!new RegExp(`^[0-9A-Fa-f]{${digits}}$`).test(text)) throw new Unread();
    this.at += digits;
    return Number.parseInt(text, 16);
  }

  /** An escape, starting at its backslash: one code point, or a set for `\d`, `\p{…}` and the like. */
  private escape(inClass: boolean): number | CharSet {
    const start = this.at;
    const next = this.source[this.at + 1];
    if (next === undefined) throw new Unread();
    this.at += 2;
    if (Object.hasOwn(CLASS_ESCAPES, next)) {
      return { ranges: CLASS_ESCAPES[next], opaque: false, source: `\\${next}` };
    }
    if (next === 'p' || next === 'P') {
      const argument = /^\{[A-Za-z0-9_=]{1,64}\}/.exec(this.source.slice(this.at, this.at + 68));
      if (!argument) throw new Unread();
      this.at += argument[0].length;
      return { ranges: [], opaque: true, source: this.source.slice(start, this.at) };
    }
    if (Object.hasOwn(CONTROL_ESCAPES, next)) return CONTROL_ESCAPES[next];
    if (next === '0') return 0;
    if (next === 'c') {
      const letter = this.source[this.at] ?? '';
      if (!/^[A-Za-z]$/.test(letter)) throw new Unread();
      this.at += 1;
      return letter.charCodeAt(0) % 32;
    }
    if (next === 'x') return this.hex(2);
    if (next === 'u') {
      if (this.source[this.at] === '{') {
        const argument = /^\{([0-9A-Fa-f]{1,6})\}/.exec(this.source.slice(this.at, this.at + 8));
        if (!argument) throw new Unread();
        this.at += argument[0].length;
        const point = Number.parseInt(argument[1], 16);
        if (point > LAST_CODE_POINT) throw new Unread();
        return point;
      }
      const unit = this.hex(4);
      // Two escapes that form a surrogate pair are one character in unicode mode.
      if (unit >= 0xd800 && unit <= 0xdbff && this.source.startsWith('\\u', this.at)) {
        const mark = this.at;
        this.at += 2;
        const low = /^[0-9A-Fa-f]{4}/.test(this.source.slice(this.at, this.at + 4))
          ? this.hex(4)
          : -1;
        if (low >= 0xdc00 && low <= 0xdfff)
          return 0x10000 + (unit - 0xd800) * 0x400 + (low - 0xdc00);
        this.at = mark;
      }
      return unit;
    }
    if (inClass && next === 'b') return 8;
    if (inClass && next === '-') return 45;
    // Backreferences, and anything that is not an escape of a syntax character.
    if (!'^$\\.*+?()[]{}|/'.includes(next)) throw new Unread();
    return next.charCodeAt(0);
  }

  private characterClass(): CharSet {
    const start = this.at;
    this.at += 1;
    const negated = this.source[this.at] === '^';
    if (negated) this.at += 1;
    const pairs: number[][] = [];
    let opaque = false;
    const member = (): number | CharSet => {
      if (this.at >= this.source.length) throw new Unread();
      if (this.source[this.at] === '\\') return this.escape(true);
      const point = this.source.codePointAt(this.at) as number;
      this.at += point > 0xffff ? 2 : 1;
      return point;
    };
    while (this.source[this.at] !== ']') {
      // With the `v` flag "&&" intersects two classes; the `u` flag reads two ampersands.
      if (this.source.startsWith('&&', this.at)) throw new Unread();
      const first = member();
      if (typeof first !== 'number') {
        if (first.opaque) opaque = true;
        else
          for (let i = 0; i < first.ranges.length; i += 2)
            pairs.push([first.ranges[i], first.ranges[i + 1]]);
        continue;
      }
      if (this.source[this.at] === '-' && this.source[this.at + 1] !== ']') {
        this.at += 1;
        const last = member();
        if (typeof last !== 'number' || last < first) throw new Unread();
        pairs.push([first, last]);
      } else pairs.push([first, first]);
    }
    this.at += 1;
    const ranges = merged(pairs);
    return {
      ranges: opaque ? [] : negated ? complement(ranges) : ranges,
      opaque,
      source: this.source.slice(start, this.at),
    };
  }
}

/** What can start a part of the pattern, and whether the part can match nothing. */
interface First {
  readonly sets: readonly CharSet[];
  readonly nullable: boolean;
}

/** What can come right after a part: characters, and/or the end of the text. */
interface Follow {
  readonly sets: readonly CharSet[];
  readonly end: boolean;
}

class Analysis {
  private readonly firsts = new Map<Node, First>();
  private readonly probes = new Map<string, RegExp | null>();
  private probed = 0;

  first(node: Node): First {
    const known = this.firsts.get(node);
    if (known) return known;
    let result: First;
    switch (node.kind) {
      case 'char':
        result = { sets: [node.set], nullable: false };
        break;
      case 'empty':
        result = { sets: [], nullable: true };
        break;
      case 'seq': {
        const sets: CharSet[] = [];
        let nullable = true;
        for (const item of node.items) {
          const first = this.first(item);
          sets.push(...first.sets);
          if (!first.nullable) {
            nullable = false;
            break;
          }
        }
        result = { sets, nullable };
        break;
      }
      case 'alt': {
        const firsts = node.options.map((option) => this.first(option));
        result = {
          sets: firsts.flatMap((first) => first.sets),
          nullable: firsts.some((first) => first.nullable),
        };
        break;
      }
      default: {
        const first = this.first(node.body);
        result = { sets: first.sets, nullable: first.nullable || node.min === 0 };
      }
    }
    this.firsts.set(node, result);
    return result;
  }

  /** Whether two sets may share a character. True unless they are shown to share none. */
  private overlap(a: CharSet, b: CharSet): boolean {
    if (!a.opaque && !b.opaque) return intersects(a.ranges, b.ranges);
    const [unknown, known] = a.opaque ? [a, b] : [b, a];
    if (known.opaque || sizeOf(known.ranges) > MAX_PROBED_SET) return true;
    let probe = this.probes.get(unknown.source);
    if (probe === undefined) {
      try {
        probe = new RegExp(`^${unknown.source}$`, 'u');
      } catch {
        probe = null;
      }
      this.probes.set(unknown.source, probe);
    }
    if (!probe) return true;
    for (let i = 0; i < known.ranges.length; i += 2) {
      for (let point = known.ranges[i]; point <= known.ranges[i + 1]; point += 1) {
        this.probed += 1;
        if (this.probed > MAX_PROBES || probe.test(String.fromCodePoint(point))) return true;
      }
    }
    return false;
  }

  private meet(sets: readonly CharSet[], others: readonly CharSet[]): boolean {
    for (const a of sets) for (const b of others) if (this.overlap(a, b)) return true;
    return false;
  }

  /**
   * How many ways the matcher may have to try for `node`, given what can follow it. 1 means
   * every choice inside is decided by the next character.
   */
  ways(node: Node, follow: Follow): number {
    switch (node.kind) {
      case 'char':
      case 'empty':
        return 1;
      case 'seq': {
        let ways = 1;
        let after = follow;
        for (let i = node.items.length - 1; i >= 0; i -= 1) {
          const item = node.items[i];
          ways *= this.ways(item, after);
          const first = this.first(item);
          after = first.nullable
            ? { sets: [...first.sets, ...after.sets], end: after.end }
            : { sets: first.sets, end: false };
        }
        return ways;
      }
      case 'alt': {
        // What each alternative can start with, counting what follows one that can be empty.
        const starts = node.options.map((option) => {
          const first = this.first(option);
          return first.nullable
            ? { sets: [...first.sets, ...follow.sets], end: follow.end }
            : { sets: first.sets, end: false };
        });
        let decided = true;
        for (let i = 0; i < starts.length && decided; i += 1) {
          for (let j = i + 1; j < starts.length && decided; j += 1) {
            if ((starts[i].end && starts[j].end) || this.meet(starts[i].sets, starts[j].sets)) {
              decided = false;
            }
          }
        }
        const each = node.options.map((option) => this.ways(option, follow));
        return decided ? Math.max(...each) : each.reduce((sum, ways) => sum + ways, 0);
      }
      default:
        return this.repeated(node.body, node.min, node.max, follow);
    }
  }

  private repeated(body: Node, min: number, max: number, follow: Follow): number {
    const lengths = max - min + 1;
    if (max === 0) return 1;
    if (body.kind === 'char') {
      // One more of the same character or what follows: decided when what follows cannot be it.
      if (lengths === 1) return 1;
      return this.meet([body.set], follow.sets) ? Math.min(lengths, WIDE) : 1;
    }
    const first = this.first(body);
    if (max === 1) {
      if (min === 1) return this.ways(body, follow);
      const decided = !first.nullable && !this.meet(first.sets, follow.sets);
      return this.ways(body, follow) * (decided ? 1 : 2);
    }
    // After one pass comes another pass or what follows the repetition.
    const inside = this.ways(body, { sets: [...first.sets, ...follow.sets], end: follow.end });
    if (min === max) return inside ** max;
    if (first.nullable) return Infinity;
    if (inside > 1) return max === Infinity ? Infinity : lengths * inside ** max;
    return this.meet(first.sets, follow.sets) ? Math.min(lengths, WIDE) : 1;
  }
}

/** The most characters a part can match, at most `WIDE`. */
function reach(node: Node): number {
  switch (node.kind) {
    case 'char':
      return 1;
    case 'empty':
      return 0;
    case 'seq':
      return Math.min(
        WIDE,
        node.items.reduce((sum, item) => sum + reach(item), 0),
      );
    case 'alt':
      return Math.max(...node.options.map(reach));
    default: {
      const inner = reach(node.body);
      return inner === 0 ? 0 : Math.min(WIDE, node.max * inner);
    }
  }
}

/**
 * The work of matching `source` against short text, in the units of the simpler count
 * (an open-ended repetition that can trade characters with what follows counts 64), or
 * `Infinity` when the pattern is not read or its work is not bounded by this analysis.
 *
 * A pattern in which the next character decides every choice costs 0: the matcher runs through
 * the text once. Otherwise the cost is the number of ways times the characters one way can
 * run through (at most 64). Lookaheads at the start are checked once each and add their own
 * cost; what follows a lookahead is unknown, so nothing inside it is decided by what follows.
 */
export function patternCost(source: string): number {
  try {
    const parser = new Parser(source);
    const tree = parser.parse();
    const analysis = new Analysis();
    let cost = 0;
    for (const lookahead of parser.lookaheads) {
      cost += analysis.ways(lookahead, { sets: [ANY], end: true }) * Math.max(1, reach(lookahead));
    }
    const ways = analysis.ways(tree, { sets: [], end: true });
    if (ways > 1) cost += ways * Math.max(1, reach(tree));
    return Number.isFinite(cost) ? cost : Infinity;
  } catch (error) {
    if (error instanceof Unread || error instanceof RangeError) return Infinity;
    throw error;
  }
}
