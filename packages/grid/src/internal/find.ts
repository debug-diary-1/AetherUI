/**
 * Context menu, find and notes slice: find in grid.
 *
 * The find is data (`grid.find`): a query and three switches. Matching is over the DISPLAYED text
 * of the visible columns of the rows of the current view, on the main thread in slices of a few
 * milliseconds: the count is found by one walk over the view that stops at a cap, and "next" and
 * "previous" look for the nearest matching cell from where the user is, so they answer long before
 * the count is known. Matching text is marked inside the cells through the cell decorator.
 * See INTERNALS.md, "Context menu, find and notes".
 */
import type { AeGridFind, AeGridFindEventDetail, AeGridResolvedRange } from '../types.js';
import { announce } from './announce.js';
import { showsItsText } from './cell-render.js';
import { Slicer } from './chunked.js';
import type { CellRef, Col, GridHost, PackedColumn, RowSource, RowView } from './contracts.js';
import { dateWriter, DateWriterRetired, isoEpoch } from './find-dates.js';
import type { DateWriter } from './find-dates.js';
import { MAX_CELL_TEXT, toEpoch } from './format.js';
import { END, LOW_FIRST, narrowDecoder, RAW_BLANK, RAW_UNITS, WIDE } from './packed-text.js';
import type { PackedText, Stretch } from './packed-text.js';
import { h as make, openPopup } from './popup.js';
import type { Popup } from './popup.js';
import { warn } from './warn.js';

/** Matching cells that are counted and remembered; beyond it the count reads "10,000+". */
export const MAX_FIND_MATCHES = 10000;
export const MAX_FIND_QUERY = 1000;
const MAX_FIND_COLUMNS = 1000;
/** Length of one slice of a search (ms). */
const SLICE_MS = 8;
/** Cells tested between two looks at the clock. */
const CLOCK_EVERY = 256;
/** Pieces of matching text marked in one cell. */
const MAX_MARKS = 50;
/**
 * Up to this many cells a search is counted in one go, without a look at the clock: the count
 * of a small grid is never an interim one, however late the machine's timers are.
 */
const INSTANT_CELLS = 50000;
const TYPING_DELAY = 150;

interface Spec {
  query: string;
  matchCase: boolean;
  wholeCell: boolean;
  columns: string[] | null;
  expandGroups: boolean;
}

interface Matcher {
  test(text: string): boolean;
  /**
   * The query as classes of code units, for a reader that has the code units of a cell and no
   * text of it (`unitsMatch`). Absent, or null, for a query that cannot be put that way.
   */
  units?(): UnitPattern | null;
  /** Start and end offsets of the matching pieces of a text that passes `test`. */
  pieces(text: string): number[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** `grid.find` as given -> a complete description, or null. Never throws. */
export function normalizeFind(input: unknown): Spec | null {
  if (input === null || input === undefined) return null;
  if (!isObject(input) || typeof input.query !== 'string') {
    warn('find must be null or { query: "text", … } and was ignored');
    return null;
  }
  if (input.query.length > MAX_FIND_QUERY) {
    warn(`find.query is longer than ${MAX_FIND_QUERY} characters and was cut`);
  }
  let columns: string[] | null = null;
  if (Array.isArray(input.columns)) {
    columns = [];
    const count = Math.min(input.columns.length, MAX_FIND_COLUMNS);
    for (let i = 0; i < count; i++) {
      const id: unknown = input.columns[i];
      if (typeof id === 'string' && id.length <= 200) columns.push(id);
    }
  } else if (input.columns !== undefined && input.columns !== null) {
    warn('find.columns must be an array of column ids and was ignored');
  }
  return {
    query: input.query.slice(0, MAX_FIND_QUERY),
    matchCase: input.matchCase === true,
    wholeCell: input.wholeCell === true,
    columns,
    expandGroups: input.expandGroups === true,
  };
}

function toJson(spec: Spec): AeGridFind {
  const find: AeGridFind = {
    query: spec.query,
    matchCase: spec.matchCase,
    wholeCell: spec.wholeCell,
  };
  if (spec.columns) find.columns = [...spec.columns];
  if (spec.expandGroups) find.expandGroups = true;
  return find;
}

/**
 * The query is literal text. Case is ignored with a regular expression made from the escaped
 * query, so the offsets it reports are offsets into the cell's own text (lower-casing a string can
 * change its length). An escaped literal cannot backtrack.
 */
/**
 * A query as find compares it with code units. `classOf` gives the class of a code unit (0: it
 * is in no part of the query), which is the same for the units the query takes for the same
 * character (`k`, `K` and the Kelvin sign, when case is ignored); `pattern` is the class of each
 * unit of the query.
 */
interface UnitPattern {
  classOf: Uint16Array;
  pattern: Uint16Array;
  /** See `backOf`. */
  back: Uint16Array;
  /**
   * By code unit: how far `unitsMatch` moves on when a cell has the unit where the query would
   * end, and 0 for a unit of the class the query ends with (then the units before it are
   * compared). The whole length of the query for a unit that is not in it.
   */
  jump: Uint16Array;
  /** How far to move on after a comparison that failed. */
  after: number;
  /** By class: the low bytes of its code units (see `RowsThatCan`). */
  lows: Uint8Array[];
  /**
   * By class: its code units as comparisons of 16 bits, the value in the low half and the mask
   * in the high (`bytesOf`, of units). One or two, each of units that differ in at most two
   * bits (a letter and its capital; a third form of the letter is far from both), or else one
   * for all the units of the class.
   */
  wides: number[][];
  whole: boolean;
  /** The query, and whether its case counts: for a search of text (`RowsThatCan.markText`). */
  text: string;
  matchCase: boolean;
  /** The query has a unit beyond U+00FF in every form: no cell stored a byte a unit matches. */
  wideOnly: boolean;
  /**
   * The classes say only what a match must have, not what is one: the query has a letter of
   * two units that has another case (`unitPattern`). The text of a cell then decides.
   */
  loose: boolean;
  /**
   * The query begins with a second half of a pair, case ignored: it is not found after a first
   * half, with which it makes a character. And `notAfter`: it ends with a first half, and is
   * not found before a second half.
   */
  notBefore: boolean;
  notAfter: boolean;
  /** Some unit of the query is, in some form, one from U+0080 to U+009F. */
  controls: boolean;
  /**
   * The query has the mark that a long text is cut with for display, which a cell can show
   * and not hold: a cell long enough to be cut is asked by its text.
   */
  cut: boolean;
}

/** A query as classes, from the class of each unit and the units of each class. */
function patternOf(
  classOf: Uint16Array,
  inQuery: number[],
  pattern: Uint16Array,
  classes: number,
  query: string,
  spec: Spec,
  loose: boolean,
): UnitPattern {
  const whole = spec.wholeCell;
  const n = pattern.length;
  const skip = new Uint16Array(classes + 1).fill(n);
  for (let j = 0; j < n - 1; j++) skip[pattern[j]] = n - 1 - j;
  const tail = pattern[n - 1];
  const jump = new Uint16Array(65536).fill(n);
  const sets: Array<Set<number>> = [];
  for (let k = 0; k <= classes; k++) sets.push(new Set());
  for (const code of inQuery) {
    const klass = classOf[code];
    jump[code] = klass === tail ? 0 : skip[klass];
    sets[klass].add(code & 255);
  }
  const lows = sets.map((set) => Uint8Array.from(set));
  // By class: [first unit, bits in which the others of the group differ from it], and the
  // same of all its units.
  const groups: number[][] = [];
  const all: number[][] = [];
  for (let k = 0; k <= classes; k++) {
    groups.push([]);
    all.push([]);
  }
  for (const code of inQuery) {
    const klass = classOf[code];
    if (all[klass].length === 0) all[klass].push(code, 0);
    else all[klass][1] |= code ^ all[klass][0];
    const group = groups[klass];
    let g = 0;
    for (; g < group.length; g += 2) {
      const differ = group[g + 1] | (code ^ group[g]);
      const rest = differ & (differ - 1);
      if ((rest & (rest - 1)) === 0) {
        group[g + 1] = differ;
        break;
      }
    }
    if (g === group.length && g <= 4) group.push(code, 0);
  }
  const wides = groups.map((group, k) => {
    const pairs = group.length <= 4 ? group : all[k];
    const tests: number[] = [];
    for (let g = 0; g < pairs.length; g += 2) {
      tests.push(((pairs[g + 1] << 16) | pairs[g] | pairs[g + 1]) >>> 0);
    }
    return tests;
  });
  // By class: whether a unit of it fits a byte, and whether one is a control of the upper half.
  const narrow = new Uint8Array(classes + 1);
  let controls = false;
  for (const code of inQuery) {
    if (code < 256) narrow[classOf[code]] = 1;
    if (code >= 0x80 && code < 0xa0) controls = true;
  }
  let wideOnly = false;
  for (let j = 0; j < n; j++) if (narrow[pattern[j]] === 0) wideOnly = true;
  return {
    classOf,
    pattern,
    back: backOf(pattern),
    jump,
    after: skip[tail],
    lows,
    wides,
    whole,
    text: query,
    matchCase: spec.matchCase,
    wideOnly,
    loose,
    notBefore: !spec.matchCase && n > 0 && (query.charCodeAt(0) & 0xfc00) === 0xdc00,
    notAfter: !spec.matchCase && n > 0 && (query.charCodeAt(n - 1) & 0xfc00) === 0xd800,
    controls,
    cut: query.includes('\u2026'),
  };
}

let units = '';

/** A text of every code unit but the halves of pairs, each once. */
function everyUnit(): string {
  if (units === '') {
    const parts: string[] = [];
    for (let code = 0; code < 65536; code += 256) {
      if (code >= 0xd800 && code < 0xe000) continue;
      let part = '';
      for (let k = 0; k < 256; k++) part += String.fromCharCode(code + k);
      parts.push(part);
    }
    units = parts.join('');
  }
  return units;
}

let lettersOfTwoUnits = '';

/** A text of every character of the first plane after the basic one, each once. */
function everyLetterOfTwoUnits(): string {
  if (lettersOfTwoUnits === '') {
    const parts: string[] = [];
    for (let code = 0x10000; code < 0x20000; code += 256) {
      let part = '';
      for (let k = 0; k < 256; k++) part += String.fromCodePoint(code + k);
      parts.push(part);
    }
    lettersOfTwoUnits = parts.join('');
  }
  return lettersOfTwoUnits;
}

/** The different characters of a query, case ignored, that are compared as code units. */
const MAX_UNIT_CLASSES = 64;

const ESCAPE = /[.*+?^${}()|[\]\\/]/g;

/**
 * The classes of a query, or null for one that is not compared unit by unit: one of too many
 * different characters. The expression that ignores case compares character by character, each with the
 * ones that fold to the same; which those are is asked of the expression itself, once.
 *
 * A character of two units (a surrogate pair) is its two units, each a class of one, and so is
 * half a pair: the expression that ignores case takes a pair for one character and half a pair
 * only where it is no part of one, which `notBefore` and `notAfter` say of the ends of a query
 * (inside a query, the units beside half a pair are the query's). A letter of two units that has
 * another case (U+10400 and U+10428) matches that one too: its halves are classes of the first
 * halves and of the second halves of those letters, which the expression is asked for. Where a
 * unit would be of two classes, the surrogate units are of two classes in all, every first half
 * and every second half, which says what a cell must have to match and leaves the answer to the
 * text of the cell (`loose`). When case counts the query is compared unit by unit as it is.
 */
function unitPattern(query: string, spec: Spec): UnitPattern | null {
  const classOf = new Uint16Array(65536);
  /** The code units that have a class. */
  const inQuery: number[] = [];
  const pattern = new Uint16Array(query.length);
  if (spec.matchCase) {
    let classes = 0;
    for (let j = 0; j < query.length; j++) {
      const code = query.charCodeAt(j);
      if (classOf[code] === 0) {
        classOf[code] = ++classes;
        inQuery.push(code);
      }
      pattern[j] = classOf[code];
    }
    return patternOf(classOf, inQuery, pattern, classes, query, spec, false);
  }
  let classes = 0;
  let halves = false;
  let loose = false;
  let cased: RegExp | undefined;
  /** The letters of two units in the query that have another case. */
  const letters = new Set<string>();
  /** By place in the query, for half a pair: the units a cell may have there. */
  const halfUnits: number[][] = [];
  try {
    // The characters of the query, one of each class, with the expression for each.
    const own: RegExp[] = [];
    const sources: string[] = [];
    const seen = new Map<string, number>();
    for (let j = 0; j < query.length; j++) {
      const char = query[j];
      const code = query.charCodeAt(j);
      if (code >= 0xd800 && code < 0xe000) {
        halves = true;
        // A letter that has, or may have, another case.
        if (code < 0xdc00 && (query.charCodeAt(j + 1) & 0xfc00) === 0xdc00) {
          cased ??= /^[\p{Cased}\p{Changes_When_Casemapped}\p{Changes_When_Casefolded}]$/u;
          const letter = query.slice(j, j + 2);
          if (cased.test(letter)) {
            // (The letters of two units that have a case are of the first plane after the
            // basic one; were one beyond it, the cell's text would decide.)
            if ((letter.codePointAt(0) as number) >= 0x20000) loose = true;
            letters.add(letter);
          }
        }
        continue;
      }
      let klass = seen.get(char);
      if (klass === undefined) {
        klass = own.findIndex((one) => one.test(char)) + 1;
        if (klass === 0) {
          const source = char.replace(ESCAPE, '\\$&');
          sources.push(source);
          own.push(new RegExp(source, 'iu'));
          klass = own.length;
        }
        seen.set(char, klass);
      }
      pattern[j] = klass;
    }
    // Each class is an expression, and each unit is asked of them: a query of a thousand
    // different characters would take 80 ms here, and is compared as text instead.
    if (own.length > MAX_UNIT_CLASSES) return null;
    classes = own.length;
    // Every code unit is asked, as one search of a text that has each of them once (half a
    // pair is no character of the query): asking them one by one took 3 to 6 ms a query.
    if (sources.length > 0) {
      const any = new RegExp(sources.join('|'), 'giu');
      for (const match of everyUnit().matchAll(any)) {
        const char = match[0];
        if (char.length === 1) {
          classOf[char.charCodeAt(0)] = own.findIndex((one) => one.test(char)) + 1;
          inQuery.push(char.charCodeAt(0));
        }
      }
    }
    // The letters of two units that match those of the query, their other cases: every such
    // character is asked once, as the single units were. A cell matches with the first half
    // of one of them and the second half of one of them, and its text says whether of the same.
    const others = new Map<string, string[]>();
    if (!loose && letters.size > 0) {
      const list = [...letters];
      const each = list.map((letter) => new RegExp(letter, 'iu'));
      for (const letter of list) others.set(letter, []);
      for (const match of everyLetterOfTwoUnits().matchAll(new RegExp(list.join('|'), 'giu'))) {
        each.forEach((one, k) => {
          if (one.test(match[0])) (others.get(list[k]) as string[]).push(match[0]);
        });
      }
    }
    /** By unit: the units it shares a place with. */
    const sharing = new Map<number, string>();
    for (let j = 0; halves && !loose && j < query.length; j++) {
      const code = query.charCodeAt(j);
      if (code < 0xd800 || code >= 0xe000) continue;
      const pair = code < 0xdc00 && (query.charCodeAt(j + 1) & 0xfc00) === 0xdc00;
      const same = pair ? (others.get(query.slice(j, j + 2)) ?? [query.slice(j, j + 2)]) : [];
      for (let half = 0; half < (pair ? 2 : 1); half++) {
        const units = pair
          ? [...new Set(same.map((letter) => letter.charCodeAt(half)))].sort()
          : [code];
        const key = units.join();
        // A unit in two classes (two letters with the same first half): the wide classes.
        for (const unit of units) {
          if ((sharing.get(unit) ?? key) !== key) loose = true;
          sharing.set(unit, key);
        }
        halfUnits[j + half] = units;
      }
      if (pair) j++;
    }
  } catch {
    return null;
  }
  if (loose) {
    const first = ++classes;
    const second = ++classes;
    for (let code = 0xd800; code < 0xe000; code++) {
      classOf[code] = code < 0xdc00 ? first : second;
      inQuery.push(code);
    }
    for (let j = 0; j < query.length; j++) {
      const code = query.charCodeAt(j);
      if (code >= 0xd800 && code < 0xe000) pattern[j] = code < 0xdc00 ? first : second;
    }
  } else if (halves) {
    for (let j = 0; j < query.length; j++) {
      const units = halfUnits[j];
      if (!units) continue;
      if (classOf[units[0]] === 0) {
        if (classes === MAX_UNIT_CLASSES) return null;
        classes++;
        for (const unit of units) {
          classOf[unit] = classes;
          inQuery.push(unit);
        }
      }
      pattern[j] = classOf[units[0]];
    }
  }
  return patternOf(classOf, inQuery, pattern, classes, query, spec, loose);
}

/**
 * Whether the code units of a cell can match the query: `units` are the cell's as 16-bit units
 * where it is stored two bytes a unit (`from` and `end` then count units), else null. What the
 * text of the cell would be told by `Matcher.test`, without the text, for a cell that shows its
 * value as it is.
 *
 * The unit of the cell where the query would end is looked at first, and says how far to move
 * on (`jump`: the whole length of the query for a unit that is not in it), so most units of a
 * cell are never looked at. Some queries make that compare much and move little (a character
 * many times with another in the middle, over cells of that character); what the comparison
 * may cost is counted, and past twice the length of the cell `unitsMatchInOnePass` takes over.
 */
function unitsMatch(
  query: UnitPattern,
  bytes: Uint8Array,
  units: Uint16Array | null,
  from: number,
  end: number,
): boolean {
  const { classOf, pattern, jump, after } = query;
  const n = pattern.length;
  const count = end - from;
  if (query.whole ? count !== n : count < n) return false;
  let left = 2 * count + 8;
  const edges = query.notBefore || query.notAfter;
  if (units === null) {
    for (let p = from + n - 1; p < end;) {
      const move = jump[bytes[p]];
      if (move !== 0) {
        p += move;
        continue;
      }
      let j = 0;
      for (let q = p - n + 1; j < n - 1 && classOf[bytes[q]] === pattern[j]; q++) j++;
      if (j === n - 1) return true;
      left -= j + 1;
      if (left < 0) return unitsMatchInOnePass(query, bytes, units, from, end);
      p += after;
    }
    return false;
  }
  for (let p = from + n - 1; p < end;) {
    const move = jump[units[p]];
    if (move !== 0) {
      p += move;
      continue;
    }
    let j = 0;
    for (let q = p - n + 1; j < n - 1 && classOf[units[q]] === pattern[j]; q++) j++;
    if (j === n - 1 && (!edges || apart(query, units, p - n + 1, p, from, end))) return true;
    left -= j + 1;
    if (left < 0) return unitsMatchInOnePass(query, bytes, units, from, end);
    p += after;
  }
  return false;
}

/**
 * `unitsMatch`, looking at each unit of the cell once whatever the query: after units that
 * matched and one that does not, the comparison goes on from the longest beginning of the query
 * that the matched units end with (`back`), not from the next position of the cell.
 */
function unitsMatchInOnePass(
  query: UnitPattern,
  bytes: Uint8Array,
  units: Uint16Array | null,
  from: number,
  end: number,
): boolean {
  const { classOf, pattern, back } = query;
  const n = pattern.length;
  let k = 0;
  for (let p = from; p < end; p++) {
    const unit = classOf[units === null ? bytes[p] : units[p]];
    while (k > 0 && unit !== pattern[k]) k = back[k - 1];
    if (unit === pattern[k] && ++k === n) {
      if (units === null || apart(query, units, p - n + 1, p, from, end)) return true;
      k = back[n - 1];
    }
  }
  return false;
}

/**
 * Whether the units of a cell from `first` to `last`, which are the query's, are not held by
 * the units beside them: half a pair that the query begins or ends with makes a character with
 * the other half where that is beside it, and is then not what the query asks for.
 */
function apart(
  query: UnitPattern,
  units: Uint16Array,
  first: number,
  last: number,
  from: number,
  end: number,
): boolean {
  if (query.notBefore && first > from && (units[first - 1] & 0xfc00) === 0xd800) return false;
  // (Where a long text is cut for display the cell shows the first half without the second.)
  return !(
    query.notAfter &&
    last + 1 < end &&
    last + 1 - from !== MAX_CELL_TEXT &&
    (units[last + 1] & 0xfc00) === 0xdc00
  );
}

/**
 * Some bytes as one comparison: a byte is one of them, or one that differs from them only in
 * bits in which they differ from each other, when it is `value` with the bits of `mask` set.
 */
function bytesOf(lows: Uint8Array): [value: number, mask: number] {
  if (lows.length === 0) return [0, 0];
  let mask = 0;
  for (let k = 1; k < lows.length; k++) mask |= lows[k] ^ lows[0];
  return [lows[0] | mask, mask];
}

/** How many bytes of a column are looked at to see which bytes are rare in it. */
const PROBE_SAMPLE = 16384;
/** Cells of a column asked by their text before it is known how many match (`cellTests`). */
const BY_TEXT_CELLS = 256;
/** The longest query, in code units, that begins a column that way. */
const BY_TEXT_QUERY = 16;
/** The ways of `RowsThatCan`. */
const BY_BYTES = 0;
const BY_TEXT = 1;
const BY_CELLS = 2;
/** Rows that `RowsThatCan` goes through at a time. */
const MARK_ROWS = 256;

/**
 * The rows of a column that can match a query, a bit a row: every other row is ruled out
 * without a look at its units.
 *
 * A row that matches holds, where the query has a unit of some class, a unit of that class, and
 * so one of the low bytes of the units of the class, whether the row is stored a byte a unit or
 * two. The class is the one whose bytes are fewest in a sample of the column (`place` is where
 * the query has it), and its bytes are told from others by the bits they share (`mask`: the bits
 * in which they differ count for nothing, so `x` and `X` are one comparison, and some other
 * bytes pass as well). Rows are gone through 256 at a time, when one of them is first asked
 * for, four bytes at a time: a word holds such a byte where `(x - 0x01010101) & ~x & 0x80808080`
 * is not zero for the word with the bits of the mask set and the value taken out. For each such
 * byte of a row the query is compared with the units around it, as it would lie were this byte
 * that unit of it (`fits`); the row is marked when one fits.
 *
 * This is what makes find over buffers cost less than find over strings. Comparing the units of
 * every cell here costs two to three times what the engine's own search of a string does; this
 * looks at a cell four bytes at a time and at its units only around the rarest unit of the
 * query, which most cells do not have.
 *
 * A query can make that compare much (two characters in turns, over cells of the same): what
 * is compared for a row is counted (`left`), and past twice the length of the row the row is
 * marked without an answer, for `unitsMatch` to give it in one pass.
 */
class RowsThatCan {
  private readonly marks: Uint8Array;
  private readonly value: number;
  private readonly mask: number;
  private readonly place: number;
  /**
   * The same for rows stored two bytes a unit, of whole units: the low byte of a unit is that
   * of many others there (of a letter of another script, a digit, a space).
   */
  private readonly wideTests: number[];
  private readonly widePlace: number;
  /** The tests, each in both halves of a word. */
  private readonly wideMasks: number;
  private readonly wideValues: number;
  private readonly wideMasks2: number;
  private readonly wideValues2: number;
  /** The rows gone through last. */
  private from = 0;
  private until = 0;
  /** By stretch: its bytes as words, and which of its rows were gone through (a bit for 256). */
  private readonly known = new Map<Stretch, { words: Uint32Array; done: Uint8Array }>();
  private left = 0;

  constructor(
    private readonly query: UnitPattern,
    private readonly text: PackedText,
  ) {
    this.marks = new Uint8Array((text.rowCount + 7) >> 3);
    const first = text.stretches[0];
    const sample = first ? first.bytes.subarray(0, PROBE_SAMPLE) : new Uint8Array(0);
    // What the first rows hold: bytes of the rows stored a byte a unit, and units of the others
    // by their class.
    const counts = new Uint32Array(256);
    const ofClass = new Uint32Array(query.lows.length);
    const { classOf, jump, after } = query;
    // How far `unitsMatch` would move for the units of each kind of row.
    let movedWide = 0;
    let movedNarrow = 0;
    let rows = 0;
    let wideRows = 0;
    let wideBytes = 0;
    let covered = 0;
    for (let from = 0; first && rows < first.ends.length; rows++) {
      const end = first.ends[rows] & END;
      if (end > sample.length) break;
      covered = end;
      if (first.ends[rows] >= WIDE) {
        from += from & 1;
        wideRows++;
        wideBytes += end - from;
        for (let p = from; p + 1 < end; p += 2) {
          const unit = sample[p] | (sample[p + 1] << 8);
          ofClass[classOf[unit]]++;
          movedWide += jump[unit] || after;
        }
      } else {
        for (let p = from; p < end; p++) {
          counts[sample[p]]++;
          movedNarrow += jump[sample[p]] || after;
        }
      }
      from = end;
    }
    // What the rows mostly are; for a query that only rows of two bytes a unit can match,
    // those rows, where there are any (the others are answered without a look at them).
    const wide = query.wideOnly ? wideRows > 0 : wideBytes * 2 > covered;
    let fewest = Infinity;
    let value = 0;
    let mask = 0;
    let place = 0;
    let fewestWide = Infinity;
    let widePlace = 0;
    for (let j = 0; j < query.pattern.length; j++) {
      const [same, differ] = bytesOf(query.lows[query.pattern[j]]);
      let sum = 0;
      for (let b = 0; b < 256; b++) if ((b | differ) === same) sum += counts[b];
      if (sum < fewest) {
        fewest = sum;
        value = same;
        mask = differ;
        place = j;
      }
      if (ofClass[query.pattern[j]] < fewestWide) {
        fewestWide = ofClass[query.pattern[j]];
        widePlace = j;
      }
    }
    this.value = value;
    this.mask = mask;
    this.place = place;
    const wideTests = query.wides[query.pattern[widePlace] ?? 0] ?? [];
    this.wideTests = wideTests;
    this.widePlace = widePlace;
    this.wideMasks = (((wideTests[0] ?? 0) >>> 16) * 0x00010001) | 0;
    this.wideValues = (((wideTests[0] ?? 0) & 0xffff) * 0x00010001) | 0;
    this.wideMasks2 = (((wideTests[1] ?? 0) >>> 16) * 0x00010001) | 0;
    this.wideValues2 = (((wideTests[1] ?? 0) & 0xffff) * 0x00010001) | 0;
    // What a row costs each way, in nanoseconds, from what was measured (INTERNALS, "Text
    // results stay in buffers"): going through its bytes as words, and, where it has such a
    // byte, looking at bytes and at the query around each; against reading the row and moving
    // through its units by what the units of the sample let `unitsMatch` move on average.
    if (rows < 1) {
      this.way = BY_BYTES;
      return;
    }
    const like = wide ? wideRows : rows - wideRows;
    const bytes = like > 0 ? (wide ? wideBytes : covered - wideBytes) / like : covered / rows;
    const such = (wide ? fewestWide : fewest) / Math.max(1, like);
    const looks = wide ? wideBytes / 2 : covered - wideBytes;
    const moved = wide ? movedWide : movedNarrow;
    const byBytes = 0.57 * bytes + Math.min(1, such) * 35 + 7 * such;
    const byCells = (((wide ? bytes / 2 : bytes) * looks) / Math.max(1, moved)) * 3.9 + 14;
    // As text: 0.9 ns a byte, to make a text of the rows and for the engine to search it. Rows
    // a byte a unit only; a query with a control of the upper half is not searched that way
    // (the text is made as windows-1252, which has other characters there).
    const byText = wide || query.controls || !narrowDecoder ? Infinity : 0.9 * bytes;
    this.way =
      // Whole cells are told by their length, and a row of bytes never matches a query that
      // needs a unit beyond a byte: both are answered for a cell before its units are read.
      query.whole
        ? BY_CELLS
        : query.wideOnly && !wide
          ? BY_BYTES
          : byCells <= Math.min(byBytes, byText)
            ? BY_CELLS
            : byText < byBytes
              ? BY_TEXT
              : BY_BYTES;
    if (this.way === BY_TEXT) {
      this.search = query.matchCase ? null : new RegExp(query.text.replace(ESCAPE, '\\$&'), 'giu');
    }
  }

  /** How the rows that can match are told, or that comparing each cell costs less. */
  private readonly way: number;
  /** For `markText` where case is ignored. */
  private search: RegExp | null = null;

  /** The rows of a column that can match, or null where `unitsMatch` for each cell costs less. */
  static of(query: UnitPattern, text: PackedText): RowsThatCan | null {
    const rows = new RowsThatCan(query, text);
    return rows.way === BY_CELLS ? null : rows;
  }

  /** False for a row that cannot match. True as well for a row the column does not have. */
  has(index: number): boolean {
    if (index < this.from || index >= this.until) {
      const stretch = this.text.stretchAt(index);
      if (!stretch) return true;
      let known = this.known.get(stretch);
      if (!known) {
        const { ends, bytes } = stretch;
        const rows = ends.length;
        const used = rows === 0 ? 0 : ends[rows - 1] & END;
        known = {
          // As far as the bytes fill words (and none, were the bytes not aligned, or the
          // first byte of a word not its lowest bits, which `mark` counts on).
          words:
            LOW_FIRST && (bytes.byteOffset & 3) === 0
              ? new Uint32Array(bytes.buffer, bytes.byteOffset, used >> 2)
              : new Uint32Array(0),
          done: new Uint8Array((Math.ceil(rows / MARK_ROWS) + 7) >> 3),
        };
        this.known.set(stretch, known);
      }
      const piece = Math.floor((index - stretch.from) / MARK_ROWS);
      const first = piece * MARK_ROWS;
      const last = Math.min(stretch.ends.length, first + MARK_ROWS);
      if ((known.done[piece >> 3] & (1 << (piece & 7))) === 0) {
        known.done[piece >> 3] |= 1 << (piece & 7);
        if (this.way !== BY_TEXT || !this.markText(stretch, first, last)) {
          this.mark(stretch, known.words, first, last);
        }
      }
      this.from = stretch.from + first;
      this.until = stretch.from + last;
    }
    return (this.marks[index >> 3] & (1 << (index & 7))) !== 0;
  }

  /**
   * Mark the rows of a piece by a search of their text: the bytes of the rows, which lie one
   * after the other, are made one text, and the engine looks for the query in it, which costs
   * less than anything done here byte by byte when the query has no rare unit and is short. A
   * match that lies across two rows is none. False, and nothing marked, for a piece with a
   * row stored two bytes a unit.
   */
  private markText(stretch: Stretch, first: number, last: number): boolean {
    const { ends, bytes } = stretch;
    for (let row = first; row < last; row++) if (ends[row] >= WIDE) return false;
    const from = first === 0 ? 0 : ends[first - 1] & END;
    const end = ends[last - 1] & END;
    if (end === from) return true;
    const text = (narrowDecoder as TextDecoder).decode(bytes.subarray(from, end));
    const { marks, search } = this;
    const query = this.query.text;
    const n = query.length;
    let row = first;
    for (let at = 0; ;) {
      let found: number;
      if (search) {
        search.lastIndex = at;
        if (!search.test(text)) break;
        // (A character of the query is a unit, and so is what the expression takes for it.)
        found = search.lastIndex - n;
      } else {
        found = text.indexOf(query, at);
        if (found < 0) break;
      }
      const place = from + found;
      while ((ends[row] & END) <= place) row++;
      const rowEnd = ends[row] & END;
      if (place + n > rowEnd) {
        at = found + 1;
        continue;
      }
      const index = stretch.from + row;
      marks[index >> 3] |= 1 << (index & 7);
      at = rowEnd - from;
    }
    return true;
  }

  private mark(stretch: Stretch, words: Uint32Array, first: number, last: number): void {
    const { ends, bytes } = stretch;
    const { marks, mask, value } = this;
    const base = stretch.from;
    const count = words.length;
    const masks = (mask * 0x01010101) | 0;
    const values = (value * 0x01010101) | 0;
    const { classOf, pattern } = this.query;
    // The unit of the query beside the one at `place`: the next, or for the last the one before.
    const near = this.place + 1 < pattern.length ? 1 : pattern.length > 1 ? -1 : 0;
    const beside = near === 0 ? 0 : pattern[this.place + near];
    const { wideOnly } = this.query;
    let from = first === 0 ? 0 : ends[first - 1] & END;
    for (let row = first; row < last; row++) {
      const end = ends[row] & END;
      if (ends[row] >= WIDE) from += from & 1;
      // The words the row has bytes in (the first and the last may hold bytes of its
      // neighbours too), then the bytes behind the last whole word.
      const wide = ends[row] >= WIDE;
      const stop = Math.min(count, (end + 3) >> 2);
      this.left = 2 * (end - from) + 8;
      let can = false;
      if (wide || wideOnly) {
        if (wide && this.wideRow(bytes, words, from, end)) {
          const index = base + row;
          marks[index >> 3] |= 1 << (index & 7);
        }
        from = end;
        continue;
      }
      for (let w = from >> 2; w < stop; w++) {
        const x = (words[w] | masks) ^ values;
        if (((x - 0x01010101) & ~x & 0x80808080) === 0) continue;
        // Such a byte is in the word: here the units of the row are looked at.
        for (let p = Math.max(from, w << 2), to = Math.min(end, (w << 2) + 4); p < to; p++) {
          if ((bytes[p] | mask) !== value) continue;
          // The unit beside it first, here: most such bytes are no part of the query, and a
          // call for each would cost more than the rest of the row.
          if (near !== 0) {
            const q = p + near;
            if (q < from || q >= end) continue;
            if (classOf[bytes[q]] !== beside) continue;
          }
          if (this.left < 0 || this.fits(bytes, from, end, false, p, this.place)) {
            can = true;
            break;
          }
        }
        if (can) break;
      }
      for (let p = Math.max(from, count << 2); p < end && !can; p++) {
        if ((bytes[p] | mask) !== value) continue;
        can = this.left < 0 || this.fits(bytes, from, end, false, p, this.place);
      }
      if (can) {
        const index = base + row;
        marks[index >> 3] |= 1 << (index & 7);
      }
      from = end;
    }
  }

  /**
   * `mark` for a row stored two bytes a unit: two units a word (the row begins at an even
   * byte; its first word may hold a unit of its neighbour), and the unit looked for as a whole.
   */
  private wideRow(bytes: Uint8Array, words: Uint32Array, from: number, end: number): boolean {
    const { wideMasks, wideValues, wideMasks2, wideValues2 } = this;
    const count = words.length;
    const stop = Math.min(count, (end + 3) >> 2);
    if (this.wideTests.length === 1) {
      for (let w = from >> 2; w < stop; w++) {
        const x = (words[w] | wideMasks) ^ wideValues;
        if (((x - 0x00010001) & ~x & 0x80008000) === 0) continue;
        if (this.wideFits(bytes, from, end, w)) return true;
      }
    } else {
      for (let w = from >> 2; w < stop; w++) {
        const word = words[w];
        const x = (word | wideMasks) ^ wideValues;
        const y = (word | wideMasks2) ^ wideValues2;
        if (((((x - 0x00010001) & ~x) | ((y - 0x00010001) & ~y)) & 0x80008000) === 0) continue;
        if (this.wideFits(bytes, from, end, w)) return true;
      }
    }
    const { classOf, pattern } = this.query;
    const klass = pattern[this.widePlace];
    for (let p = Math.max(from, count << 2); p < end - 1; p += 2) {
      if (classOf[bytes[p] | (bytes[p + 1] << 8)] !== klass) continue;
      if (this.left < 0 || this.fits(bytes, from, end, true, p, this.widePlace)) return true;
    }
    return false;
  }

  /** Whether the query lies in a row of two bytes a unit with a unit of word `w` at its place. */
  private wideFits(bytes: Uint8Array, from: number, end: number, w: number): boolean {
    const { widePlace } = this;
    const { classOf, pattern } = this.query;
    const klass = pattern[widePlace];
    const near = widePlace + 1 < pattern.length ? 1 : pattern.length > 1 ? -1 : 0;
    const to = Math.min(end - 1, (w << 2) + 4);
    for (let p = Math.max(from, w << 2); p < to; p += 2) {
      if (classOf[bytes[p] | (bytes[p + 1] << 8)] !== klass) continue;
      // The unit beside it first, as in `mark`.
      if (near !== 0) {
        const q = p + 2 * near;
        if (q < from || q >= end - 1) continue;
        if (classOf[bytes[q] | (bytes[q + 1] << 8)] !== pattern[widePlace + near]) continue;
      }
      if (this.left < 0 || this.fits(bytes, from, end, true, p, widePlace)) return true;
    }
    return false;
  }

  /** Whether the query lies in the row with its unit at `place` on the byte at `at`. */
  private fits(
    bytes: Uint8Array,
    from: number,
    end: number,
    wide: boolean,
    at: number,
    place: number,
  ): boolean {
    const { classOf, pattern, whole } = this.query;
    const n = pattern.length;
    let k = 0;
    let is = true;
    if (!wide) {
      const start = at - place;
      if (start < from || start + n > end) return false;
      if (whole && (start !== from || start + n !== end)) return false;
      while (k < n && classOf[bytes[start + k]] === pattern[k]) k++;
    } else {
      // (The high byte of a unit is no unit.)
      if (((at - from) & 1) !== 0) return false;
      const start = at - 2 * place;
      if (start < from || start + 2 * n > end) return false;
      if (whole && (start !== from || start + 2 * n !== end)) return false;
      for (let p = start; k < n; k++, p += 2) {
        if (classOf[bytes[p] | (bytes[p + 1] << 8)] !== pattern[k]) break;
      }
      // Half a pair at an end of the query, beside its other half (`apart`).
      if (k === n) {
        const { notBefore, notAfter } = this.query;
        const after = start + 2 * n;
        if (notBefore && start > from && (bytes[start - 1] & 0xfc) === 0xd8) is = false;
        else if (
          notAfter &&
          after < end &&
          (after - from) >> 1 !== MAX_CELL_TEXT &&
          (bytes[after + 1] & 0xfc) === 0xdc
        ) {
          is = false;
        }
      }
    }
    // What was compared counts whether or not the query is found there: a query that lies
    // at every other unit of a cell beside the other half of a pair is compared in whole each
    // time.
    this.left -= k + 1;
    return is && k === n;
  }
}

/**
 * For each beginning of a query, how long the longest shorter beginning is that it also ends
 * with: where `unitsMatch` goes on after a unit that does not match. Without it a query of one
 * character many times and then another, over cells of that character, is compared from every
 * position of a cell to its end: a million steps for a cell of 2,000 characters.
 */
function backOf(pattern: Uint16Array): Uint16Array {
  const back = new Uint16Array(pattern.length);
  for (let j = 1, k = 0; j < pattern.length; j++) {
    while (k > 0 && pattern[j] !== pattern[k]) k = back[k - 1];
    if (pattern[j] === pattern[k]) k++;
    back[j] = k;
  }
  return back;
}

function makeMatcher(spec: Spec): Matcher | null {
  const query = spec.query;
  if (query === '') return null;
  let asUnits: UnitPattern | null | undefined;
  const units = (): UnitPattern | null => (asUnits ??= unitPattern(query, spec));
  if (spec.matchCase) {
    if (spec.wholeCell) {
      return { test: (text) => text === query, units, pieces: (text) => [0, text.length] };
    }
    return {
      test: (text) => text.includes(query),
      units,
      pieces(text) {
        const out: number[] = [];
        let at = text.indexOf(query);
        while (at >= 0 && out.length < 2 * MAX_MARKS) {
          out.push(at, at + query.length);
          at = text.indexOf(query, at + query.length);
        }
        return out;
      },
    };
  }
  const escaped = query.replace(ESCAPE, '\\$&');
  let test: RegExp;
  let all: RegExp;
  try {
    test = new RegExp(spec.wholeCell ? `^(?:${escaped})$` : escaped, 'iu');
    all = new RegExp(escaped, 'giu');
  } catch {
    // A lone surrogate cannot be part of a Unicode pattern: compare lower-cased text instead.
    const lower = query.toLowerCase();
    return {
      test: (text) =>
        spec.wholeCell ? text.toLowerCase() === lower : text.toLowerCase().includes(lower),
      pieces: () => [],
    };
  }
  return {
    test: (text) => test.test(text),
    units,
    pieces(text) {
      if (spec.wholeCell) return [0, text.length];
      const out: number[] = [];
      all.lastIndex = 0;
      let found = all.exec(text);
      while (found && out.length < 2 * MAX_MARKS) {
        if (found[0].length === 0) break;
        out.push(found.index, found.index + found[0].length);
        found = all.exec(text);
      }
      return out;
    },
  };
}

interface GridElement extends HTMLElement {
  ranges: AeGridResolvedRange[];
  expandAll(): void;
  readonly scrollElement: HTMLElement | null;
}

/** Whether the cell of a row (by source index) matches; `ready` does what its first call would. */
interface CellTest {
  (source: number): boolean;
  ready?: () => void;
}

/** One walk over the view that counts the matching cells. */
interface Scan {
  view: RowView;
  source: RowSource;
  cols: Col[];
  layoutVersion: number;
  contentVersion: number;
  /** View rows and column ordinals (into `cols`) of the matches found, in view order. */
  rows: number[];
  ords: number[];
  capped: boolean;
  done: boolean;
  /**
   * Not started: calculated columns that are searched are still being computed. The grid
   * paints again when they are complete, and the count starts then.
   */
  waiting: boolean;
  /** Per column of `cols`: whether the cell of a row (by source index) matches. */
  tests: CellTest[];
  /**
   * A date column's writer turned out not to write what the grid shows (find-dates.ts): what
   * was counted with it is not trusted, and the count starts over without it.
   */
  retired: boolean;
  abort: AbortController;
}

/**
 * Values whose match is remembered per column, at most; and the number of lookups after which
 * remembering is looked at again: it is given up when the memory is full and few lookups find
 * their value in it (a column of a million different values).
 */
const MEMO_MAX = 65_536;
const MEMO_TRIAL = 4096;

/**
 * Numbers that between them show every character a formatted number can have, and the longest
 * runs of digits it can have: whole numbers of four to twenty-two digits (where a locale starts
 * to group, and what a format without grouping writes), and decimals down to the last one a
 * format keeps (a small number is written with zeros in front: `1e-19` has nineteen decimals).
 */
const NUMBER_SAMPLES = [
  0,
  1234.5,
  9999,
  12345.678,
  123456,
  0.12345678901234568,
  // A run of ones that ends where the format cuts the decimals, wherever that is (a format
  // keeps up to a hundred): the longest run of decimals the column can show.
  1.111111111111111e-1,
  1.111111111111111e-16,
  1.111111111111111e-31,
  1.111111111111111e-46,
  1.111111111111111e-61,
  1.111111111111111e-76,
  1.111111111111111e-91,
  1234567890.125,
  -1234567890.125,
  9876543210,
  0.000001234,
  -0.5,
  1e21,
  -1e21,
  1e-7,
  -1e-7,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
];

/**
 * Whether a query can match the text of any number in a column, judged by the characters
 * formatted numbers are made of: a search for a name need not format a million prices. Only
 * for formats that write numbers with digits, separators, signs and one fixed symbol; a format
 * with words (compact notation, currency names) is never ruled out.
 */
function numbersCanMatch(h: GridHost, col: Col, spec: Spec): boolean {
  const format = col.format;
  if (format) {
    if (format.kind === 'number' ? format.notation === 'compact' : format.kind !== 'percent') {
      if (format.kind !== 'currency' || format.currencyDisplay === 'name') return true;
    }
  }
  let alphabet = '';
  for (const sample of NUMBER_SAMPLES) alphabet += `${h.format(sample, col)}\n`;
  return withinAlphabet(alphabet, spec) && digitRunsFit(alphabet, spec, NUMBER_RUN_TRUSTED);
}

/**
 * The longest run of digits the samples show is the longest any number of the column shows,
 * when it is at most this long: digits are then grouped (a whole number without grouping has
 * as many digits as it is large, and the samples go up to twenty-two), and the decimals are
 * cut where the format cuts them.
 */
const NUMBER_RUN_TRUSTED = 20;
/** Dates: the digits of a day, a time or a year, never two of them without a sign between. */
const DATE_RUN_TRUSTED = 4;

function longestDigitRun(text: string): number {
  let best = 0;
  for (const found of text.matchAll(DIGITS)) {
    // Counted in characters: the digits of some scripts are two code units each.
    let run = 0;
    for (const _digit of found[0]) run++;
    if (run > best) best = run;
  }
  return best;
}
const DIGITS = /\p{Nd}+/gu;
const DIGIT = /^\p{Nd}$/u;

/**
 * Whether the query's digits can stand in a text of the column: "98765" is in no number that is
 * written "98,765", so a search for an id need not format a million prices. `samples` are texts
 * that show the longest run of digits the column writes; a longer run than `trusted` means the
 * column has no such limit, and nothing is ruled out.
 */
function digitRunsFit(samples: string, spec: Spec, trusted: number): boolean {
  const asked = longestDigitRun(spec.query);
  if (asked < 2) return true;
  const shown = longestDigitRun(samples);
  return shown > trusted || asked <= shown;
}

/** Whether every character of the query is one of `alphabet`, compared as the matcher compares. */
function withinAlphabet(alphabet: string, spec: Spec): boolean {
  for (const char of spec.query) {
    if (spec.matchCase) {
      if (!alphabet.includes(char)) return false;
      continue;
    }
    let found: boolean;
    try {
      // The same comparison as the matcher's.
      found = new RegExp(char.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), 'iu').test(alphabet);
    } catch {
      return true;
    }
    if (!found) return false;
  }
  return true;
}

/**
 * Moments that between them show every word a formatted date can have in the Gregorian calendar,
 * next to every other word it can stand next to: each month with each day of the week and each
 * hour of the day (a locale may name parts of the day, and may write names without a space
 * between them), at the full hour, a quarter and a half past, so that a time zone of a half or
 * three quarters of an hour has its full hours too. Fifteen days of each month: fourteen of them
 * are whole days of that month in every time zone, so each day of the week is there twice, and
 * an hour that a change of clocks leaves out is there on the other one. They also show every
 * digit, and the longest run of digits (the four of the year).
 */
const DATE_SAMPLES: number[] = (() => {
  const samples: number[] = [];
  for (let month = 0; month < 12; month++) {
    for (let day = 2; day <= 16; day++) {
      for (let hour = 0; hour < 24; hour++) {
        for (const minute of [0, 15, 30]) samples.push(Date.UTC(2023, month, day, hour, minute));
      }
    }
  }
  return samples;
})();
/**
 * The dates the samples answer for: the years 1 to 9999, a day inside (time zones). Before year
 * 1 a date has an era, and beyond 9999 a year of more digits.
 */
const DATE_RULE_MIN = -62_135_510_400_000;
const DATE_RULE_MAX = 253_402_214_399_999;

const calendars = new Map<string, string>();

/** The calendar the dates of a locale are written in ('' when it cannot be told). */
function calendarOf(locale: string | undefined): string {
  const key = locale ?? '';
  let calendar = calendars.get(key);
  if (calendar === undefined) {
    try {
      calendar = new Intl.DateTimeFormat(locale).resolvedOptions().calendar;
    } catch {
      calendar = '';
    }
    if (calendars.size > 50) calendars.clear();
    calendars.set(key, calendar);
  }
  return calendar;
}

/** Whether the column writes its dates with `Intl.DateTimeFormat` (as `CellFormatter.text` decides). */
const showsDates = (col: Col): boolean =>
  col.format ? col.format.kind === 'date' : col.type === 'date';

/**
 * The texts of the sample dates of a format in a locale, one per line; null when they answer
 * for nothing. Kept, since they are some thousands of dates to format: once per format.
 */
const dateTexts = new Map<string, DateSamples | null>();

/** The sample texts of a format, the characters they are made of, and their longest run of digits. */
interface DateSamples {
  text: string;
  alphabet: string;
  run: number;
}

function sampleDates(h: GridHost, col: Col, writer: DateWriter | null): DateSamples | null {
  const format = col.format;
  const key = JSON.stringify([h.locale ?? null, format ?? col.type]);
  const known = dateTexts.get(key);
  if (known !== undefined) return known;
  let samples: DateSamples | null = null;
  // The name of a time zone is a word that changed over the years, and another calendar than
  // the Gregorian has months and eras that one year does not show.
  const zoned =
    format !== null &&
    format !== undefined &&
    format.kind === 'date' &&
    (format.timeStyle === 'full' || format.timeStyle === 'long');
  if (!zoned && calendarOf(h.locale) === 'gregory') {
    const seen = new Set<string>();
    // (Put together from days and times formatted once where that can be done: thirteen
    // thousand dates formatted one by one are a long task.)
    for (const sample of DATE_SAMPLES) seen.add(writer?.text(sample) ?? h.format(sample, col));
    const text = [...seen].join('\n');
    // Digits that are letters (a numbering system written with words) run into the names.
    if (countDigits(text.slice(0, 200)) >= 3) {
      // (Looked through once per format, not once per query: they are a third of a megabyte.)
      samples = { text, alphabet: [...new Set(text)].join(''), run: longestDigitRun(text) };
    }
  }
  if (dateTexts.size >= 24) dateTexts.clear();
  dateTexts.set(key, samples);
  return samples;
}

function countDigits(text: string): number {
  let count = 0;
  for (const char of text) if (DIGIT.test(char)) count++;
  return count;
}

const LETTERS = /[\p{L}\p{M}]+/gu;

/**
 * Whether a query can match the text of a date of the column (one of the years 1 to 9999),
 * judged by what formatted dates are made of: a search for a name need not format a million
 * dates. The query's characters must all be characters of dates, its digits must fit the digits
 * of a date, and each of its words must be in a word of a date ("Nassau" is in no month and no
 * day of the week, "mar" is in March).
 */
function datesCanMatch(h: GridHost, col: Col, spec: Spec, writer: DateWriter | null): boolean {
  const samples = sampleDates(h, col, writer);
  if (samples === null) return true;
  // A character is in the texts when it is one of their characters, compared one to one.
  if (!withinAlphabet(samples.alphabet, spec)) return false;
  const asked = longestDigitRun(spec.query);
  if (asked >= 2 && samples.run <= DATE_RUN_TRUSTED && asked > samples.run) return false;
  for (const word of spec.query.match(LETTERS) ?? []) {
    if (spec.matchCase) {
      if (!samples.text.includes(word)) return false;
      continue;
    }
    let found: boolean;
    try {
      // The same comparison as the matcher's.
      found = new RegExp(word.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), 'iu').test(samples.text);
    } catch {
      return true;
    }
    if (!found) return false;
  }
  return true;
}

/** A format equal to the one `CellFormatter` writes the dates of a column with, and its writer. */
function writerOf(h: GridHost, col: Col): DateWriter | null {
  const format = col.format;
  const options: Intl.DateTimeFormatOptions = {};
  if (format && format.kind === 'date') {
    if (format.dateStyle) options.dateStyle = format.dateStyle;
    if (format.timeStyle) options.timeStyle = format.timeStyle;
    if (!format.dateStyle && !format.timeStyle) options.dateStyle = 'medium';
    if (format.timeZone) options.timeZone = format.timeZone;
  } else options.dateStyle = 'medium';
  try {
    // (Whether it is equal is not taken on trust: the writer holds every text against the grid's.)
    return dateWriter(h, col, new Intl.DateTimeFormat(h.locale, options), !!options.timeZone);
  } catch {
    return null;
  }
}

const escapeLiteral = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/**
 * The ways a match can lie across the two blocks of a text: for each cut of the query in two,
 * whether a block ends with the first piece and whether a block starts with the second, compared
 * as the matcher compares. Null when the matcher's comparison cannot be cut like that (whole
 * cell, a query of more than 31 pieces, a pattern that cannot be built).
 *
 * Why a cut is enough. With `matchCase` the matcher is `includes`: an occurrence that starts in
 * the first block and ends in the second is cut by the end of the first block after some
 * `k` code units. Otherwise the matcher is the escaped query as a pattern with the flags `iu`:
 * a sequence of single characters, each of which consumes exactly one code point of the text
 * (case folding under `u` maps code points to code points), so a match across the blocks is
 * cut between two of the query's code points, the blocks being well-formed strings.
 */
function cuts(spec: Spec): {
  ends: Array<(text: string) => boolean>;
  starts: Array<(text: string) => boolean>;
} | null {
  if (spec.wholeCell) return null;
  const ends: Array<(text: string) => boolean> = [];
  const starts: Array<(text: string) => boolean> = [];
  const query = spec.query;
  if (spec.matchCase) {
    if (query.length > 31) return null;
    for (let k = 1; k < query.length; k++) {
      const head = query.slice(0, k);
      const tail = query.slice(k);
      ends.push((text) => text.endsWith(head));
      starts.push((text) => text.startsWith(tail));
    }
    return { ends, starts };
  }
  const points = [...query];
  if (points.length > 31) return null;
  try {
    // The matcher's own pattern: when it cannot be built the matcher compares another way.
    new RegExp(escapeLiteral(query), 'iu');
    for (let k = 1; k < points.length; k++) {
      const head = new RegExp(`(?:${escapeLiteral(points.slice(0, k).join(''))})$`, 'iu');
      const tail = new RegExp(`^(?:${escapeLiteral(points.slice(k).join(''))})`, 'iu');
      ends.push((text) => head.test(text));
      starts.push((text) => tail.test(text));
    }
  } catch {
    return null;
  }
  return { ends, starts };
}

/** Not looked at yet, in the stores below. Answers are -1 (a match) or bits from 0 up. */
const UNSEEN = -2;
/** Days kept in an array around the first day seen (some 179 years); others in a map. */
const DAY_WINDOW = 65_536;

/** What a scan knows per day, or per time of day: a number per key, `UNSEEN` at first. */
interface Seen {
  get(key: number): number;
  set(key: number, value: number): void;
}

/** Per time of day: there are at most 86,400 of them. */
function seenTimes(): Seen {
  const slots = new Int32Array(86_400).fill(UNSEEN);
  return {
    get: (key) => slots[key],
    set(key, value) {
      slots[key] = value;
    },
  };
}

/** Per day: an array for the days around the first one, a map for the rest. */
function seenDays(): Seen {
  const slots = new Int32Array(DAY_WINDOW).fill(UNSEEN);
  const far = new Map<number, number>();
  let base = Number.NaN;
  return {
    get(key) {
      const at = key - base;
      if (at >= 0 && at < DAY_WINDOW) return slots[at];
      return far.get(key) ?? UNSEEN;
    },
    set(key, value) {
      if (base !== base) base = key - DAY_WINDOW / 2;
      const at = key - base;
      if (at >= 0 && at < DAY_WINDOW) slots[at] = value;
      else far.set(key, value);
    },
  };
}

/**
 * Whether the text of a moment matches, from the texts of its day and its time (find-dates.ts):
 * a day or a time that was seen before in this scan is not looked at again. Undefined when the
 * writer cannot answer for the moment.
 */
function dateTest(
  writer: DateWriter,
  matcher: Matcher,
  spec: Spec,
): (epoch: number) => boolean | undefined {
  const order = writer.order;
  if (order === 'D' || order === 'T') {
    const ofDay = order === 'D';
    const seen = ofDay ? seenDays() : seenTimes();
    return (epoch) => {
      if (!writer.locate(epoch)) return undefined;
      const key = ofDay ? writer.day : writer.time;
      let result = seen.get(key);
      if (result === UNSEEN) {
        const blocks = ofDay ? writer.dateBlocks(epoch) : writer.timeBlocks(epoch);
        result = matcher.test(blocks[0]) ? -1 : 0;
        seen.set(key, result);
      }
      return result === -1;
    };
  }
  const cut = order === 'DT' || order === 'TD' ? cuts(spec) : null;
  if (!cut) {
    return (epoch) => {
      const text = writer.text(epoch);
      return text === undefined ? undefined : matcher.test(text);
    };
  }
  // Per day and per time: -1 when its block holds a match; else, as bits, the cuts of the
  // query whose first piece the first block ends with, or whose second piece the second
  // block starts with. The text matches when a block does, or when both have a cut in common.
  const dayFirst = order === 'DT';
  const days = seenDays();
  const times = seenTimes();
  const bits = (text: string, tests: Array<(text: string) => boolean>): number => {
    if (matcher.test(text)) return -1;
    let mask = 0;
    for (let k = 0; k < tests.length; k++) if (tests[k](text)) mask |= 1 << k;
    return mask;
  };
  return (epoch) => {
    if (!writer.locate(epoch)) return undefined;
    let day = days.get(writer.day);
    if (day === UNSEEN) {
      day = bits(writer.dateBlocks(epoch)[0], dayFirst ? cut.ends : cut.starts);
      days.set(writer.day, day);
    }
    let time = times.get(writer.time);
    if (time === UNSEEN) {
      time = bits(writer.timeBlocks(epoch)[0], dayFirst ? cut.starts : cut.ends);
      times.set(writer.time, time);
    }
    return day === -1 || time === -1 || (day & time) !== 0;
  };
}

/**
 * The tests of a scan, one per column. A column of numbers, dates or yes/no whose cells show
 * their text (calculated ones too) shows a text that depends on the value alone, and formatting
 * is what a search costs: a value seen before is not formatted again, and where the query
 * cannot match any number or any date, numbers and dates are not formatted at all. Every other
 * cell is asked for the text it displays.
 */
function cellTests(
  h: GridHost,
  cols: readonly Col[],
  matcher: Matcher,
  spec: Spec,
  retired: () => void,
) {
  return cols.map((col): CellTest => {
    const general = (source: number): boolean => {
      const text = h.displayText(source, col);
      return text !== '' && matcher.test(text);
    };
    // Calculated text that is kept in buffers (packed-text.ts) and shown as it is: the query is
    // compared with the code units of a cell, in whatever order the rows come, and no text is
    // made of a cell that cannot match. A cell shows its value, cut when it is very long, so
    // what matches a cell is in its value. The cells that do not show what the buffers hold (a
    // row in error shows its marker, a written cell its new text) are asked the general way,
    // and so is a cell whose units match: the text of the cell has the last word.
    const units = matcher.units;
    if (
      units &&
      col.formula !== undefined &&
      col.type === 'text' &&
      col.format === null &&
      !col.cell &&
      !col.special &&
      h.shownSource.packed
    ) {
      let version = -1;
      let packed: PackedColumn | undefined;
      let query: UnitPattern | null | undefined;
      // The rows that can match; they are the buffers', and go with them.
      let of: PackedText | null = null;
      let rows: RowsThatCan | null = null;
      // While most cells match there is nothing to rule out, and each is asked by its text
      // alone: a search that every cell matches ends at the most matches there may be after
      // a few thousand cells, and what is made ready for the units would take longer. (For a
      // short query: a long one can cost the engine its length at every place of a cell.)
      let byText = spec.query.length <= BY_TEXT_QUERY ? BY_TEXT_CELLS : 0;
      let matched = 0;
      // What is done for a cell now and then is kept out of what is done for every cell, which
      // is short: with the rest in it, a search of many short cells took a sixth longer.
      /** Before the buffers are at hand: 1 or 2 for a cell that is answered (yes, no), else 0. */
      const first = (source: number): number => {
        if (byText > 0) {
          const is = general(source);
          if (is) matched++;
          if (--byText === 0 && matched * 4 >= BY_TEXT_CELLS) {
            byText = BY_TEXT_CELLS;
            matched = 0;
          }
          return is ? 1 : 2;
        }
        version = h.contentVersion;
        packed = h.shownSource.packed?.(col);
        if (!packed) return general(source) ? 1 : 2;
        if (query === undefined) query = units();
        if (packed.data !== of) {
          of = packed.data;
          rows = query ? RowsThatCan.of(query, of) : null;
        }
        return 0;
      };
      /** A cell that no row was ruled out for, by its units. */
      const compared = (query: UnitPattern, data: PackedText, source: number): boolean => {
        const kind = data.raw(source);
        // (A blank cell shows nothing.)
        if (kind === RAW_BLANK) return false;
        if (kind !== RAW_UNITS) return general(source);
        if (query.cut) {
          const length = (data.rawEnd - data.rawFrom) >> (data.rawWide ? 1 : 0);
          if (length > MAX_CELL_TEXT) return general(source);
        }
        if (!data.rawWide) {
          if (query.wideOnly) return false;
          return (
            unitsMatch(query, data.rawBytes, null, data.rawFrom, data.rawEnd) && general(source)
          );
        }
        const wide = data.rawUnits();
        if (wide === null) return general(source);
        return (
          unitsMatch(query, data.rawBytes, wide, data.rawFrom >> 1, data.rawEnd >> 1) &&
          general(source)
        );
      };
      return (source) => {
        if (!packed || packed.data.retired || version !== h.contentVersion) {
          const answer = first(source);
          if (answer !== 0) return answer === 1;
        }
        if (!query || !packed) return general(source);
        const codes = packed.codes;
        if (codes !== null && codes[source] !== 0) return general(source);
        const data = packed.data;
        const written = data.written;
        if (written !== null && written.has(source)) return general(source);
        // (A row is ruled out by what it holds; a cell cut for display shows a mark besides.)
        if (rows !== null && !rows.has(source)) return query.cut && compared(query, data, source);
        return compared(query, data, source);
      };
    }
    // A renderer may show another field or a name of its own; text needs no formatting.
    if (!showsItsText(col) || col.special || col.type === 'text') return general;
    const numbers = col.type === 'number' && !numbersCanMatch(h, col, spec);
    // Dates: put together from the texts of days and times where that can be done exactly.
    // Made ready when the column is first looked at (`ready`), not all columns in one task.
    let noDates = false;
    let written: ((epoch: number) => boolean | undefined) | null = null;
    let waiting = showsDates(col);
    const ready = (): void => {
      waiting = false;
      let writer = writerOf(h, col);
      try {
        noDates = !datesCanMatch(h, col, spec, writer);
      } catch (error) {
        if (!(error instanceof DateWriterRetired)) throw error;
        writer = null;
        noDates = !datesCanMatch(h, col, spec, null);
      }
      written = writer ? dateTest(writer, matcher, spec) : null;
    };
    let memo: Map<unknown, boolean> | null = new Map();
    let dates: Map<number, boolean> | null = new Map();
    let lookups = 0;
    let hits = 0;
    // 0 and -0 are one key of a map, and not one text.
    let zero: boolean | undefined;
    let negativeZero: boolean | undefined;
    const test: CellTest = (source) => {
      if (waiting) ready();
      const value = h.value(source, col);
      if (value === null || value === undefined) return false;
      if (noDates || written) {
        // What `CellFormatter.text` writes as a date; anything else is shown as it is. (The
        // time value `toEpoch` gives: a text in the form of JSON dates is read without `Date`.)
        const epoch =
          typeof value === 'string' ? (isoEpoch(value) ?? toEpoch(value)) : toEpoch(value);
        if (noDates && epoch >= DATE_RULE_MIN && epoch <= DATE_RULE_MAX) return false;
        if (written && epoch === epoch) {
          try {
            const result = written(epoch);
            if (result !== undefined) return result;
          } catch (error) {
            if (!(error instanceof DateWriterRetired)) throw error;
            written = null;
            retired();
          }
        }
      }
      if (typeof value === 'number') {
        if (numbers) return false;
        if (value === 0) {
          if (Object.is(value, -0)) return (negativeZero ??= general(source));
          return (zero ??= general(source));
        }
      }
      const isDate = value instanceof Date;
      if (typeof value === 'object' && !isDate) return general(source);
      const map = isDate ? dates : memo;
      if (!map) return general(source);
      const key = isDate ? value.getTime() : value;
      const known = (map as Map<unknown, boolean>).get(key);
      lookups++;
      if (known !== undefined) {
        hits++;
        return known;
      }
      const result = general(source);
      if (map.size < MEMO_MAX) (map as Map<unknown, boolean>).set(key, result);
      if (lookups >= MEMO_TRIAL) {
        // No room for more values, and mostly values that are not remembered: remembering
        // costs more than it saves. (A column of a few thousand prices never gets here.)
        if (map.size >= MEMO_MAX && hits < MEMO_TRIAL / 4) memo = dates = null;
        lookups = hits = 0;
      }
      return result;
    };
    if (waiting) test.ready = ready;
    return test;
  });
}

/** What a cell shows of the find, to write the DOM only when it changes. */
interface Marked {
  wrap: HTMLElement;
  key: string;
}

export interface FindPart {
  /** The `find` property. */
  find: AeGridFind | null;
  step(direction: 1 | -1): void;
  open(): void;
  close(): void;
  connect(host: GridHost): void;
  disconnect(): void;
  keydown(event: KeyboardEvent, active: CellRef | null): boolean;
  /** Escape for the find bar, asked after every layer declined the key. */
  fallbackKey(event: KeyboardEvent): boolean;
  afterPaint(): void;
  decorate(cell: HTMLElement, viewIndex: number, sourceIndex: number, col: Col, text: string): void;
}

export function findPart(): FindPart {
  let host: GridHost | null = null;
  let spec: Spec | null = null;
  let matcher: Matcher | null = null;
  /** Bumps with every new matcher, for the cells' cache keys. */
  let matcherId = 0;
  let scan: Scan | null = null;
  /** The match the user is on: a source row of `currentData` and a column. */
  let current: { source: number; colId: string } | null = null;
  let currentData: RowSource | null = null;
  /** A "next"/"previous" that is still looking. */
  let seeking: AbortController | null = null;
  /** What that one was asked: kept so that it can be asked again of a count that starts over. */
  let sought: { direction: 1 | -1; inclusive: boolean } | null = null;
  let startTimer = 0;
  /** A query typed into the bar whose search has not started yet goes to its first match. */
  let pendingJump = false;
  /** The grid is leaving the document: the bar closes, the find stays. */
  let detaching = false;
  let working = false;
  /** The count as it was last announced. */
  let lastSaid = '';
  const marked = new WeakMap<HTMLElement, Marked>();
  /** Cells whose value a widget shows and that carry `data-find` instead of marks in their text. */
  const flagged = new WeakMap<HTMLElement, string>();
  /** Ids of the columns being searched, for the decorator. */
  let searched: ReadonlySet<string> = new Set();
  let searchedLayout = -1;

  // The bar.
  let bar: {
    popup: Popup;
    input: HTMLInputElement;
    matchCase: HTMLInputElement;
    wholeCell: HTMLInputElement;
    count: HTMLElement;
  } | null = null;

  const grid = () => (host as GridHost).element as GridElement;
  const isRtl = () => getComputedStyle((host as GridHost).element).direction === 'rtl';

  // ---------------------------------------------------------------- what is searched

  /** The view whose rows are searched: displayed rows, or every filtered row. */
  const searchView = (h: GridHost): RowView => (spec && spec.expandGroups ? h.dataView : h.view);

  function searchColumns(h: GridHost): Col[] {
    const only = spec && spec.columns ? new Set(spec.columns) : null;
    const cols: Col[] = [];
    for (const laid of h.layout.cols) {
      if (laid.col.special) continue;
      if (only && !only.has(laid.col.id)) continue;
      cols.push(laid.col);
    }
    return cols;
  }

  function searchedIds(h: GridHost): ReadonlySet<string> {
    if (searchedLayout !== h.layout.version) {
      searchedLayout = h.layout.version;
      searched = new Set(searchColumns(h).map((col) => col.id));
    }
    return searched;
  }

  /** Whether the scan still answers for what the grid shows. */
  function fresh(h: GridHost, s: Scan): boolean {
    return (
      s.view === searchView(h) &&
      s.source === h.source &&
      s.layoutVersion === h.layout.version &&
      s.contentVersion === h.contentVersion
    );
  }

  // ---------------------------------------------------------------- reporting

  function setWorking(on: boolean): void {
    if (on === working) return;
    working = on;
    host?.setWorking(on);
  }

  function syncWorking(): void {
    setWorking((scan !== null && !scan.done) || seeking !== null);
  }

  /** Position of the current match in the scan's list: its index, or -1 when it is not known. */
  function ordinal(h: GridHost, s: Scan): number {
    if (!current || currentData !== h.source) return -1;
    const row = s.view.viewIndexOf(current.source);
    const ord = s.cols.findIndex((col) => col.id === current?.colId);
    if (row < 0 || ord < 0) return -1;
    const at = lowerBound(s, row, ord);
    return at < s.rows.length && s.rows[at] === row && s.ords[at] === ord ? at : -1;
  }

  /** Index of the first remembered match at or after a position. */
  function lowerBound(s: Scan, row: number, ord: number): number {
    let low = 0;
    let high = s.rows.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (s.rows[mid] < row || (s.rows[mid] === row && s.ords[mid] < ord)) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  /** Server-side rows: some rows of the view are not here, so a count is that of the loaded rows. */
  const partial = (h: GridHost): boolean => typeof h.view.loadedSpans === 'function';

  function statusText(): string {
    const h = host;
    if (!h || !spec || !matcher) return '';
    const text = countText(h);
    // The bar and the announcement say what was searched when that is not every row.
    return partial(h) && scan && scan.done ? h.msg('findPartial', { text }) : text;
  }

  function countText(h: GridHost): string {
    const s = scan;
    if (!s) return h.msg('findSearching');
    const count = Math.min(s.rows.length, MAX_FIND_MATCHES);
    if (!s.done && count === 0) return h.msg('findSearching');
    if (count === 0) return h.msg('findNone');
    const shown = count.toLocaleString(h.locale);
    // While the count runs, the number is what was found so far: said as "that many and
    // more", like a count that was cut off, never as the number of matches.
    const more = s.capped || !s.done;
    const at = ordinal(h, s);
    if (at >= 0 && at < MAX_FIND_MATCHES) {
      return h.msg(more ? 'findPositionCapped' : 'findPosition', {
        current: (at + 1).toLocaleString(h.locale),
        count: shown,
      });
    }
    return h.msg(more ? 'findCountCapped' : 'findCount', { count: shown }, count);
  }

  /** Bring the bar's count up to date; with `say`, also the live region and the event. */
  /**
   * Bring the bar's count up to date and, with `say`, tell the application and the user. A count
   * made again because something was painted or edited (`recount`) is spoken only when it reads
   * differently: it must not talk over what the edit, or anything else, just announced.
   */
  function report(say: boolean, recount = false): void {
    const h = host;
    if (!h) return;
    const text = statusText();
    if (bar && bar.count.textContent !== text) bar.count.textContent = text;
    if (!say) return;
    const s = scan;
    let position: AeGridFindEventDetail['current'] = null;
    if (current && currentData === h.source) {
      const rowIndex = h.view.viewIndexOf(current.source);
      if (rowIndex >= 0) position = { rowIndex, columnId: current.colId };
    }
    const detail: AeGridFindEventDetail = {
      query: spec ? spec.query : '',
      matchCount: s ? Math.min(s.rows.length, MAX_FIND_MATCHES) : 0,
      capped: s ? s.capped : false,
      searching: !!matcher && (!s || !s.done),
      current: position,
    };
    // Server-side rows: the count is that of the loaded rows.
    if (partial(h)) detail.partial = true;
    if (text && !(recount && text === lastSaid)) announce(text);
    lastSaid = text;
    h.emit('ae-grid-find', detail);
  }

  // ---------------------------------------------------------------- marks in cells

  /** Fill the rendered cells again, so every one of them is decorated with the current state. */
  function remark(): void {
    const h = host;
    if (!h) return;
    // This bump of the content version is ours, not a change of the data: a scan that was up to
    // date stays so.
    if (scan && scan.contentVersion === h.contentVersion) scan.contentVersion++;
    h.repaint(true);
  }

  /** The text node the renderer writes the cell's text into: its first child that is text. */
  function textNodeOf(cell: HTMLElement): Text | null {
    for (let node = cell.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 3) return node as Text;
    }
    return null;
  }

  function unmark(cell: HTMLElement, state: Marked, text: string): void {
    state.wrap.remove();
    marked.delete(cell);
    const node = textNodeOf(cell);
    if (node && node.data !== text) node.data = text;
  }

  function unflag(cell: HTMLElement): void {
    cell.removeAttribute('data-find');
    flagged.delete(cell);
  }

  function decorate(
    cell: HTMLElement,
    _viewIndex: number,
    sourceIndex: number,
    col: Col,
    text: string,
  ): void {
    const state = marked.get(cell);
    const flag = flagged.get(cell);
    const h = host;
    // Most of the time nothing is being found and the cell carries nothing: a few checks.
    if (!matcher || !h) {
      if (state) unmark(cell, state, text);
      if (flag !== undefined) unflag(cell);
      return;
    }
    // A cell whose value a widget shows (`column.cell`) is searched by what the widget displays.
    // The widget is not rebuilt as text and marks: the cell itself is flagged, and its own text
    // node stays empty as the renderer left it.
    const widget = !!col.cell && cell.querySelector(':scope > .cell-widget') !== null;
    if (widget) {
      text = sourceIndex >= 0 ? h.displayText(sourceIndex, col) : '';
      if (state) unmark(cell, state, '');
    } else if (flag !== undefined) {
      unflag(cell);
    }
    const hit =
      sourceIndex >= 0 &&
      text !== '' &&
      !col.special &&
      searchedIds(h).has(col.id) &&
      matcher.test(text);
    if (!hit) {
      if (state && !widget) unmark(cell, state, text);
      if (widget && flag !== undefined) unflag(cell);
      return;
    }
    const isCurrent =
      current !== null &&
      currentData === h.source &&
      current.source === sourceIndex &&
      current.colId === col.id;
    if (widget) {
      const value = isCurrent ? 'current' : 'match';
      if (flag !== value) {
        cell.setAttribute('data-find', value);
        flagged.set(cell, value);
      }
      return;
    }
    const key = `${matcherId}|${isCurrent ? 1 : 0}|${text}`;
    const node = textNodeOf(cell);
    if (!node) return;
    if (state && state.key === key && state.wrap.parentNode === cell) {
      // The renderer writes its node only when the text changes, and then the key changes too.
      if (node.data !== '') node.data = '';
      return;
    }
    const pieces = matcher.pieces(text);
    if (pieces.length === 0) {
      if (state) unmark(cell, state, text);
      return;
    }
    // The same text, as text nodes and <mark> elements: nothing is ever parsed as markup.
    const wrap = state ? state.wrap : make('span', 'find-text');
    wrap.textContent = '';
    let at = 0;
    for (let i = 0; i < pieces.length; i += 2) {
      if (pieces[i] > at) wrap.appendChild(document.createTextNode(text.slice(at, pieces[i])));
      const mark = document.createElement('mark');
      mark.className = isCurrent ? 'find-match find-current' : 'find-match';
      mark.setAttribute('part', isCurrent ? 'find-match find-current' : 'find-match');
      mark.textContent = text.slice(pieces[i], pieces[i + 1]);
      wrap.appendChild(mark);
      at = pieces[i + 1];
    }
    if (at < text.length) wrap.appendChild(document.createTextNode(text.slice(at)));
    node.data = '';
    if (wrap.parentNode !== cell) node.after(wrap);
    marked.set(cell, { wrap, key });
  }

  // ---------------------------------------------------------------- the count

  function stopScan(): void {
    clearTimeout(startTimer);
    startTimer = 0;
    if (scan) scan.abort.abort();
    scan = null;
    if (seeking) seeking.abort();
    seeking = null;
    sought = null;
  }

  /**
   * A date column's writer was retired (find-dates.ts): the count starts over without it, and
   * a "next" or "previous" that was still looking looks again in the new count, from where it
   * was asked (the current match and the active cell have not moved).
   */
  function recount(): void {
    const again = sought;
    startScan();
    if (again) seek(again.direction, again.inclusive);
  }

  /** Start counting over what the grid shows now. The first slice runs at once. */
  function startScan(): void {
    const h = host;
    stopScan();
    if (!h || !matcher) {
      syncWorking();
      report(true);
      return;
    }
    const s: Scan = {
      view: searchView(h),
      source: h.source,
      cols: searchColumns(h),
      layoutVersion: h.layout.version,
      contentVersion: h.contentVersion,
      rows: [],
      ords: [],
      capped: false,
      done: false,
      waiting: false,
      tests: [],
      retired: false,
      abort: new AbortController(),
    };
    s.tests = cellTests(h, s.cols, matcher, spec as Spec, () => {
      s.retired = true;
    });
    scan = s;
    // Calculated columns are still being computed: their cells are counted when they are all
    // there (the grid paints again then, with a new content version, which starts the count).
    if (h.calcPending && s.cols.some((col) => col.formula !== undefined)) {
      s.waiting = true;
      syncWorking();
      report(true);
      return;
    }
    // The current match is kept while its cell still matches.
    if (current) {
      const col = s.cols.find((entry) => entry.id === current?.colId);
      const keep =
        currentData === h.source &&
        col !== undefined &&
        // Server slice: the rows of a server's levels have source indices beyond `rowCount`.
        current.source < (h.source.indexSpace ?? h.source.rowCount) &&
        s.view.viewIndexOf(current.source) >= 0 &&
        matcher.test(h.displayText(current.source, col));
      if (!keep) current = null;
    }
    const tests = s.tests;
    const count = s.view.rowCount;
    const width = s.cols.length;
    let row = 0;
    let cells = 0;
    const instant = count * Math.max(1, width) <= INSTANT_CELLS;
    // Server-side rows: only the loaded rows can be searched, and only they are walked, so the
    // work is bounded by what is here and not by the number of rows the server has.
    const spans = s.view.loadedSpans ? s.view.loadedSpans(0, count - 1) : null;
    let span = 0;
    const slicer = new Slicer(s.abort.signal, SLICE_MS);
    const finish = () => {
      s.done = true;
      syncWorking();
      report(true, true);
    };
    let readied = 0;
    const work = (): void => {
      if (scan !== s || host !== h) return;
      if (!fresh(h, s)) {
        // The rows changed under the walk: `afterPaint` starts another.
        return;
      }
      // The columns are made ready one by one, each with a look at the clock: the samples of
      // a date format are some milliseconds of work, and a grid may have many formats.
      while (readied < width) {
        tests[readied++].ready?.();
        if (!instant && readied < width && slicer.due) {
          slicer.pause().then(work, () => {});
          return;
        }
      }
      for (; row < count; row++) {
        if (spans) {
          while (span < spans.length && spans[span][1] < row) span++;
          if (span >= spans.length) break;
          if (row < spans[span][0]) row = spans[span][0];
        }
        const source = s.view.sourceAt(row);
        if (source >= 0) {
          for (let ord = 0; ord < width; ord++) {
            const matches = tests[ord](source);
            if (s.retired) {
              // (find-dates.ts: never, as far as anyone knows.) Once more, without the writer.
              recount();
              return;
            }
            if (matches) {
              if (s.rows.length >= MAX_FIND_MATCHES) {
                s.capped = true;
                finish();
                return;
              }
              s.rows.push(row);
              s.ords.push(ord);
            }
          }
          cells += width;
        }
        if (!instant && cells >= CLOCK_EVERY) {
          cells = 0;
          if (slicer.due) {
            row++;
            report(false);
            slicer.pause().then(work, () => {});
            return;
          }
        }
      }
      finish();
    };
    work();
    syncWorking();
  }

  /** Start the count after the current task (or a short wait, while the user types). */
  function scheduleScan(delay = 0): void {
    clearTimeout(startTimer);
    if (scan) scan.abort.abort();
    scan = null;
    if (seeking) seeking.abort();
    seeking = null;
    sought = null;
    startTimer = window.setTimeout(() => {
      startTimer = 0;
      startScan();
      if (pendingJump) {
        pendingJump = false;
        seek(1, true);
      }
    }, delay);
    report(false);
  }

  /** Make sure a scan for the present state exists (it may still be running). */
  function ensureScan(): Scan | null {
    const h = host;
    if (!h || !matcher) return null;
    if (!scan || !fresh(h, scan)) startScan();
    return scan;
  }

  // ---------------------------------------------------------------- next and previous

  /** Go to a match: make its cell the active cell, scroll to it and mark it as the current one. */
  function goTo(s: Scan, row: number, ord: number): void {
    const h = host;
    if (!h) return;
    const source = s.view.sourceAt(row);
    const col = s.cols[ord];
    if (source < 0 || !col) return;
    let displayRow = h.view.viewIndexOf(source);
    if (displayRow < 0 && spec && spec.expandGroups) {
      // Inside a collapsed group: open the groups, so the row is displayed.
      grid().expandAll();
      displayRow = h.view.viewIndexOf(source);
    }
    if (displayRow < 0 || !h.layout.byId.has(col.id)) return;
    current = { source, colId: col.id };
    currentData = h.source;
    // Focus follows only when it is on a cell (F3 in the grid); typing in the bar keeps it there.
    const root = h.overlay.getRootNode() as ShadowRoot;
    const onCell = !!root.activeElement && root.activeElement.classList.contains('cell');
    h.setActive(displayRow, col.id, onCell);
    remark();
    report(true);
  }

  function nothingFound(): void {
    const h = host;
    if (!h) return;
    if (current) {
      current = null;
      remark();
    }
    report(true);
    announce(h.msg('findNone'));
  }

  /**
   * Go to the nearest match in a direction from a position, going around the ends. With
   * `inclusive`, a match at the position itself counts.
   */
  function seek(direction: 1 | -1, inclusive: boolean): void {
    const h = host;
    const s = ensureScan();
    if (!h || !s || !matcher) return;
    if (seeking) seeking.abort();
    seeking = null;
    sought = null;
    const asked = inclusive;
    const count = s.view.rowCount;
    const width = s.cols.length;
    if (count === 0 || width === 0) {
      nothingFound();
      return;
    }
    // From the current match; else from the active cell, which may itself be the first match.
    let fromRow = -1;
    let fromOrd = 0;
    if (current && currentData === h.source) {
      fromRow = s.view.viewIndexOf(current.source);
      fromOrd = s.cols.findIndex((col) => col.id === current?.colId);
    } else {
      inclusive = true;
    }
    if (fromRow < 0 || fromOrd < 0) {
      inclusive = true;
      const active = h.active;
      const source = active && active.row >= 0 ? h.view.sourceAt(active.row) : -1;
      fromRow = source >= 0 ? s.view.viewIndexOf(source) : -1;
      // The active cell's column counts only on a row that is searched (not on the header).
      fromOrd =
        active && fromRow >= 0 ? s.cols.findIndex((col) => col.id === active.col.col.id) : -1;
      if (fromRow < 0) fromRow = direction > 0 ? 0 : count - 1;
      if (fromOrd < 0) fromOrd = direction > 0 ? 0 : width - 1;
    }

    if (s.done && !s.capped) {
      // Every match is known: a binary search.
      const total = s.rows.length;
      if (total === 0) {
        nothingFound();
        return;
      }
      let at = lowerBound(s, fromRow, fromOrd);
      const exact = at < total && s.rows[at] === fromRow && s.ords[at] === fromOrd;
      if (direction > 0) {
        if (exact && !inclusive) at++;
      } else if (!(exact && inclusive)) {
        at--;
      }
      at = ((at % total) + total) % total;
      goTo(s, s.rows[at], s.ords[at]);
      return;
    }

    // The count is not known (yet), or was cut off: look at the cells themselves, in slices.
    const abort = new AbortController();
    seeking = abort;
    sought = { direction, inclusive: asked };
    const slicer = new Slicer(abort.signal, SLICE_MS);
    let visited = 0;
    let row = fromRow;
    let cells = 0;
    const end = (found: boolean, atRow = 0, atOrd = 0) => {
      if (seeking === abort) {
        seeking = null;
        sought = null;
      }
      syncWorking();
      if (found) goTo(s, atRow, atOrd);
      else nothingFound();
    };
    const work = (): void => {
      if (seeking !== abort || host !== h) return;
      if (!fresh(h, s)) {
        seeking = null;
        sought = null;
        syncWorking();
        return;
      }
      // The start row is visited twice: first the cells after the start, last the ones before.
      for (; visited <= count; visited++) {
        const source = s.view.sourceAt(row);
        // A row that is not loaded has nothing to match; it still counts towards the slice.
        if (source >= 0 && !h.source.isLoaded(source)) cells++;
        else if (source >= 0) {
          let low = 0;
          let high = width - 1;
          if (visited === 0) {
            if (direction > 0) low = fromOrd + (inclusive ? 0 : 1);
            else high = fromOrd - (inclusive ? 0 : 1);
          } else if (visited === count) {
            if (direction > 0) high = fromOrd;
            else low = fromOrd;
          }
          for (
            let ord = direction > 0 ? low : high;
            direction > 0 ? ord <= high : ord >= low;
            ord += direction
          ) {
            const matches = s.tests[ord](source);
            if (s.retired) {
              recount();
              return;
            }
            if (matches) {
              end(true, row, ord);
              return;
            }
          }
          cells += width;
        }
        row = (row + direction + count) % count;
        if (cells >= CLOCK_EVERY) {
          cells = 0;
          if (slicer.due) {
            visited++;
            slicer.pause().then(work, () => {});
            return;
          }
        }
      }
      end(false);
    };
    work();
    syncWorking();
  }

  // ---------------------------------------------------------------- the property

  function setSpec(next: Spec | null, fromBar: boolean): void {
    const h = host;
    spec = next;
    matcher = next ? makeMatcher(next) : null;
    matcherId++;
    lastSaid = '';
    searchedLayout = -1;
    if (!matcher) current = null;
    if (!fromBar) syncBar();
    if (!h) return;
    if (!matcher) {
      stopScan();
      syncWorking();
      remark();
      report(true);
      return;
    }
    const cells = searchView(h).rowCount * Math.max(1, searchColumns(h).length);
    if (fromBar && cells > INSTANT_CELLS) scheduleScan(TYPING_DELAY);
    else startScan();
    remark();
    // Typing looks for the first match from where the user is, as a browser's find does.
    if (fromBar && cells <= INSTANT_CELLS) seek(1, true);
    else if (fromBar) pendingJump = true;
  }

  // ---------------------------------------------------------------- the bar

  function syncBar(): void {
    if (!bar) return;
    const query = spec ? spec.query : '';
    if (bar.input.value !== query) bar.input.value = query;
    bar.matchCase.checked = !!spec && spec.matchCase;
    bar.wholeCell.checked = !!spec && spec.wholeCell;
    report(false);
  }

  function fromBar(): void {
    if (!bar) return;
    setSpec(
      {
        query: bar.input.value.slice(0, MAX_FIND_QUERY),
        matchCase: bar.matchCase.checked,
        wholeCell: bar.wholeCell.checked,
        columns: spec ? spec.columns : null,
        expandGroups: spec ? spec.expandGroups : false,
      },
      true,
    );
  }

  /** A header cell to own the bar: a pinned one when there is one (it is never taken away). */
  function ownerCell(h: GridHost): HTMLElement | null {
    const layout = h.layout;
    const candidates = [...layout.left, ...layout.right, ...layout.center];
    for (const laid of candidates) {
      const cell = h.cellElement(-1, laid.col.id);
      if (cell) return cell;
    }
    return null;
  }

  /**
   * What the bar must not cover: the control that has focus (the cell or its editor, a control of
   * the side bar), or, while focus is in the bar itself, the active cell, which is where a match
   * the user steps to is shown.
   */
  function keepInSight(h: GridHost): DOMRect | null {
    const root = h.overlay.getRootNode() as ShadowRoot;
    let focused: Element | null = root.activeElement;
    if (focused && bar && bar.popup.el.contains(focused)) focused = null;
    if (focused) {
      // A composite widget (the tree of the Columns panel) has its focus on one of its items.
      const item = focused.getAttribute('aria-activedescendant');
      if (item) focused = root.getElementById(item) ?? focused;
    } else {
      const active = h.active;
      focused = active && active.row >= 0 ? h.cellElement(active.row, active.col.col.id) : null;
    }
    return focused ? focused.getBoundingClientRect() : null;
  }

  /**
   * The top inline-end corner of the body, where the bar sits. It covers the first rows there,
   * so when the focused control (or the current match) would be under it, it sits in the bottom
   * corner instead, unless it would cover the control there as well.
   */
  function anchor(): DOMRect | null {
    const h = host;
    const viewport = h ? grid().scrollElement : null;
    if (!h || !viewport) return null;
    const rect = viewport.getBoundingClientRect();
    const left = rect.left + viewport.clientLeft;
    const bottom = rect.top + viewport.clientTop + viewport.clientHeight;
    const top = bottom - h.bodyHeight;
    const width = Math.max(0, viewport.clientWidth - 16);
    const atTop = new DOMRect(left + 8, top + 2, width, 0);
    if (!bar) return atTop;
    const keep = keepInSight(h);
    if (!keep) return atTop;
    const box = bar.popup.el.getBoundingClientRect();
    // Where the popup would be for an anchor line at `y` (it is placed 2px below its anchor).
    const covers = (y: number) =>
      keep.bottom > y &&
      keep.top < y + 2 + box.height &&
      keep.right > box.left &&
      keep.left < box.right;
    if (!covers(atTop.y)) return atTop;
    const low = bottom - 4 - box.height;
    return low > atTop.y && !covers(low) ? new DOMRect(left + 8, low, width, 0) : atTop;
  }

  function openBar(): void {
    const h = host;
    if (!h) return;
    if (bar) {
      bar.input.focus();
      bar.input.select();
      return;
    }
    const cell = ownerCell(h);
    if (!cell) return;
    const msg = h.msg;
    const content = make('div', 'find-bar-content');
    const input = make('input', 'popup-input find-input', {
      part: 'popup-input find-input',
      type: 'text',
      'aria-label': msg('findInput'),
      placeholder: msg('findInput'),
      autocomplete: 'off',
      spellcheck: 'false',
      maxlength: String(MAX_FIND_QUERY),
    });
    const count = make('span', 'find-count', { part: 'find-count' });
    const option = (label: string): [HTMLLabelElement, HTMLInputElement] => {
      const field = make('label', 'popup-check find-option', { part: 'find-option' });
      const box = make('input', '', { type: 'checkbox' });
      field.append(box, make('span', '', undefined, label));
      return [field, box];
    };
    const [caseField, matchCase] = option(msg('findMatchCase'));
    const [wholeField, wholeCell] = option(msg('findWholeCell'));
    const button = (className: string, label: string, act: () => void) => {
      const control = make('button', `popup-button find-button ${className}`, {
        part: 'popup-button find-button',
        type: 'button',
        'aria-label': label,
        title: label,
      });
      control.addEventListener('click', act);
      return control;
    };
    const previous = button('find-previous', msg('findPrevious'), () => step(-1));
    const next = button('find-next', msg('findNext'), () => step(1));
    const closer = button('find-close', msg('findClose'), () => close());
    content.append(input, count, caseField, wholeField, previous, next, closer);

    input.addEventListener('input', fromBar);
    matchCase.addEventListener('change', fromBar);
    wholeCell.addEventListener('change', fromBar);
    content.addEventListener('keydown', (event) => {
      const command = event.ctrlKey || event.metaKey;
      if (event.key === 'F3' || (event.key === 'Enter' && event.target === input)) {
        event.preventDefault();
        step(event.shiftKey ? -1 : 1);
      } else if (command && !event.altKey && event.key.toLowerCase() === 'f') {
        // Already here: the browser's own find is not what was asked for.
        event.preventDefault();
        input.focus();
        input.select();
      }
    });

    // Focus that moves without a paint (into the side bar, say) may land under the bar.
    const root = h.overlay.getRootNode() as ShadowRoot;
    const follow = () => bar?.popup.reposition();
    root.addEventListener('focusin', follow);
    const popup = openPopup({
      hostCell: cell,
      anchor,
      role: 'search',
      label: msg('findLabel'),
      part: 'find-bar',
      content,
      rtl: isRtl(),
      persistent: true,
      alignEnd: true,
      // Never wider than the grid: its controls wrap instead.
      maxWidth: () => grid().getBoundingClientRect().width,
      onClose: (restoreFocus) => {
        bar = null;
        root.removeEventListener('focusin', follow);
        if (detaching) return;
        // Closing the bar ends the find.
        setSpec(null, true);
        if (!restoreFocus || host !== h) return;
        const active = h.active;
        if (active) h.setActive(active.row, active.col.col.id, true, false);
      },
    });
    bar = { popup, input, matchCase, wholeCell, count };
    if (!spec) spec = normalizeFind({ query: '' });
    syncBar();
    popup.reposition();
    input.focus();
    input.select();
  }

  function close(): void {
    const h = host;
    if (bar && h) {
      const root = h.overlay.getRootNode() as ShadowRoot;
      bar.popup.close(bar.popup.el.contains(root.activeElement));
    } else if (spec) {
      setSpec(null, false);
    }
  }

  function step(direction: 1 | -1): void {
    if (!host || !matcher) return;
    pendingJump = false;
    seek(direction, false);
  }

  return {
    get find() {
      return spec ? toJson(spec) : null;
    },
    set find(value: AeGridFind | null) {
      pendingJump = false;
      setSpec(normalizeFind(value), false);
    },

    step,
    open: openBar,
    close,

    connect(next) {
      host = next;
      if (matcher) startScan();
    },

    disconnect() {
      // What must not outlive the document: timers, walks that are under way, and the bar. The
      // find itself stays; a finished count stays with it, an unfinished one starts again with
      // the next paint or the next step.
      clearTimeout(startTimer);
      startTimer = 0;
      if (seeking) seeking.abort();
      seeking = null;
      sought = null;
      if (scan && !scan.done) {
        scan.abort.abort();
        scan = null;
      }
      syncWorking();
      // Closing the bar ends the find; removing the grid from the document does not.
      detaching = true;
      bar?.popup.close(false);
      detaching = false;
    },

    keydown(event, _active) {
      const h = host;
      if (!h) return false;
      const command = event.ctrlKey || event.metaKey;
      if (command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        openBar();
        return bar !== null;
      }
      if (event.key === 'F3' && !command && !event.altKey && matcher) {
        step(event.shiftKey ? -1 : 1);
        return true;
      }
      return false;
    },

    fallbackKey(event) {
      // Escape from a cell closes the bar, but only once nothing else wanted the key: a note or
      // a tooltip that shows is dismissed first, and a cell range is cleared first.
      if (
        event.key === 'Escape' &&
        bar &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        bar.popup.close(true);
        return true;
      }
      return false;
    },

    afterPaint() {
      const h = host;
      if (!h) return;
      if (bar) {
        if (bar.popup.el.isConnected) {
          bar.popup.reposition();
        } else {
          // The header cell that owned the bar was taken out of the DOM (scrolled away, rebuilt).
          const cell = ownerCell(h);
          if (cell) bar.popup.rehome(cell);
          else bar.popup.close(false);
        }
      }
      if (!matcher) return;
      // New rows, columns or cell text: count again. Started after this paint, not inside it.
      if (startTimer === 0 && (!scan || !fresh(h, scan))) scheduleScan(0);
    },

    decorate,
  };
}
