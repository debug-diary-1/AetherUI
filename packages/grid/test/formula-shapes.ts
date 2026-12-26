/**
 * The calculated columns that formula-cost.test.ts and the heavy run (test/heavy) both use, each
 * with what it must show for a row: the same formulas are held against a reference in every row
 * over a few thousand rows, and computed over a million rows in the heavy run.
 */

/** A calculated column, and what its cell holds for a row with this note and this number. */
export interface CostColumn {
  id: string;
  type?: 'text';
  formula: string;
  expect: (note: string, n: number) => string;
}

export const list = <T>(n: number, item: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => item(i));

export const nest = (name: string, depth: number, inner: string): string =>
  `${`${name}(`.repeat(depth)}${inner}${')'.repeat(depth)}`;

const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'];

/** A note of exactly `length` characters, with spaces to trim and capitals to change. */
export function noteOf(row: number, length: number): string {
  let text = `  Order ${row}:  `;
  for (let k = row; text.length < length; k++) {
    text += `${WORDS[k % 8]} ${WORDS[(k * 7 + 3) % 8].toUpperCase()},  `;
  }
  return text.slice(0, length);
}

/** What `TRIM` makes of text. */
export const trimmed = (text: string): string => text.trim().replace(/ {2,}/g, ' ');

/**
 * The two columns that were refused at a million rows when a piece counted as long as the text
 * it was cut from: a short piece of a long note in small letters, and another one trimmed.
 */
export const TWO_PIECES: readonly CostColumn[] = [
  {
    id: 'start',
    type: 'text',
    formula: 'LOWER(LEFT([note], 20))',
    expect: (note) => note.slice(0, 20).toLowerCase(),
  },
  {
    id: 'middle',
    type: 'text',
    formula: 'TRIM(MID([note], 3, 30))',
    expect: (note) => trimmed(note.slice(2, 32)),
  },
];

/** Six short text formulas over a note and a number. */
export const SIX_SHORT: readonly CostColumn[] = [
  {
    id: 'a',
    type: 'text',
    formula: 'LOWER(LEFT([note], 20))',
    expect: (note) => note.slice(0, 20).toLowerCase(),
  },
  {
    id: 'b',
    type: 'text',
    formula: 'TRIM(MID([note], 3, 30))',
    expect: (note) => trimmed(note.slice(2, 32)),
  },
  {
    id: 'c',
    type: 'text',
    formula: 'UPPER(RIGHT([note], 12))',
    expect: (note) => note.slice(-12).toUpperCase(),
  },
  {
    id: 'd',
    type: 'text',
    formula: 'CONCAT(LEFT([note], 10), " / ", [n])',
    expect: (note, n) => `${note.slice(0, 10)} / ${n}`,
  },
  {
    id: 'e',
    type: 'text',
    formula: 'IF([n] > 45, "high", LEFT(TRIM([note]), 5))',
    expect: (note, n) => (n > 45 ? 'high' : trimmed(note).slice(0, 5)),
  },
  {
    id: 'f',
    type: 'text',
    formula: 'TRIM(LOWER(MID([note], 40, 24)))',
    expect: (note) => trimmed(note.slice(39, 63).toLowerCase()),
  },
];

/** Eight number columns that each read all of the note twice. */
export const EIGHT_WHOLE: readonly CostColumn[] = list(8, (i) => ({
  id: `c${i}`,
  formula: `LEN(TRIM([note])) + LEN(LOWER([note])) + ${i}`,
  expect: (note: string) => String(trimmed(note).length + note.length + i),
}));

/** Sixteen columns of arithmetic and comparisons on a number. */
export const SIXTEEN_NUMBERS: readonly CostColumn[] = list(16, (i) => ({
  id: `c${i}`,
  formula: `IF([n] * ${i + 1} >= 90, ROUND([n] / ${i + 2}, 2), [n] + ${i})`,
  expect: (_note: string, n: number) =>
    String(n * (i + 1) >= 90 ? Math.round((n / (i + 2)) * 100) / 100 : n + i),
}));

/**
 * 64 columns that each cut eight characters from one text column, each from another place: 59
 * of them were refused at 300,000 rows when a piece counted as long as its text.
 */
export const CUTS: readonly CostColumn[] = list(64, (i) => ({
  id: `c${i}`,
  type: 'text' as const,
  formula: `MID([note], ${i + 1}, 8)`,
  expect: (note: string) => note.slice(i, i + 8),
}));

/** Five text columns of the whole note; four of 239 characters a row fill the bound at a million rows. */
export const WHOLE_TEXT: readonly CostColumn[] = [
  { id: 'c0', type: 'text', formula: 'UPPER([note])', expect: (note) => note.toUpperCase() },
  { id: 'c1', type: 'text', formula: 'LOWER([note])', expect: (note) => note.toLowerCase() },
  { id: 'c2', type: 'text', formula: 'TRIM([note])', expect: (note) => trimmed(note) },
  { id: 'c3', type: 'text', formula: 'UPPER(LOWER([note]))', expect: (note) => note.toUpperCase() },
  { id: 'c4', type: 'text', formula: 'LOWER(UPPER([note]))', expect: (note) => note.toLowerCase() },
];

/** What is given to the grid of a column: its definition without the reference. */
export const defs = (columns: readonly CostColumn[], width = 150): object[] =>
  columns.map(({ id, type, formula }) => ({ id, ...(type ? { type } : {}), formula, width }));

/**
 * A number column that does too much: three sums of 44 changes of case of a long text each. Over
 * text of 1,000 characters that is more than the grid computes for all its calculated columns
 * together from 76,000 rows on, and over 10,000 characters from 7,600 rows on.
 */
export const NESTED_CASE = list(
  3,
  () => `LEN(${nest('UPPER', 22, nest('LOWER', 22, '[long]'))})`,
).join('+');

/**
 * Columns that would fill the memory, each made another way from `parts` copies of a text
 * column `[long]` whose values are `length` characters long; `length` beside them, which reads
 * one of them, and `short`, which costs little and is computed.
 */
export function tooMuchText(parts: number, length: number): Array<Omit<CostColumn, 'expect'>> {
  const join = (count: number, part: string) => `CONCAT(${list(count, () => part).join(',')})`;
  return [
    { id: 'joined', type: 'text', formula: join(parts, '[long]') },
    // A count far beyond the text cuts nothing off.
    { id: 'whole', type: 'text', formula: `LEFT(${join(parts, '[long]')}, 1000000)` },
    // Halves, joined again.
    { id: 'pieces', type: 'text', formula: join(parts * 2, `LEFT([long], ${length / 2})`) },
    // A count that is computed can be anything: the piece counts as the whole text.
    { id: 'counted', type: 'text', formula: `RIGHT(${join(parts, '[long]')}, [n])` },
    { id: 'length', formula: 'LEN([joined])' },
    { id: 'short', type: 'text', formula: 'LEFT([long], 5)' },
  ];
}
