/**
 * What the formulas of calculated columns cost, estimated from their shape before anything is
 * computed: the steps of work over all rows, and the memory the text of the results takes. The
 * grid refuses a calculated column that would take a set of columns over its bounds
 * (`formulaBudget`), so no formula can keep a page busy without end or fill its memory; the
 * validator of agent documents counts the same steps against its own, smaller budget.
 *
 * The estimate follows the work the grid does. Every value, column reference, operator and
 * function call is one step a row. A part that reads text pays one more step for every
 * character it reads: reading text as a number, comparing it, joining it, trimming it or
 * changing its case takes time in proportion to its length. A part that only measures text,
 * passes it on or cuts a piece from it does not read it. `FORMULA_FUNCTIONS` below says for
 * every function of the language what it reads and how long its result can be; the other parts
 * are:
 *
 * - `fixed`, a value written in the formula: as long as written (8 for a number or yes/no);
 * - `ref`, a column: what `sizeOf` says it holds, the longest value and the sum over all rows;
 * - operators (`+ - * / % ^`, `AND`, `OR`, `NOT`, signs): `scalar`, they read their sides and
 *   give a number or yes/no; a comparison (`compare`) reads both sides in small letters.
 *
 * Lengths are kept twice: the longest value of a row, and the total over all rows. The totals
 * are what the bounds of a whole column are about, so one long value among a million short ones
 * does not count as a million long ones.
 *
 * This file has no imports and is written to exist twice, word for word: here for the grid, and
 * in `packages/agent/src` for the validator of agent documents, which must not depend on the
 * grid.
 */

/**
 * The shape of a formula: what each part reads and how long its result can get. `args` are the
 * parts a part is made of, in order.
 */
export interface FormulaShape {
  readonly kind:
    | 'fixed'
    | 'ref'
    | 'concat'
    | 'same'
    | 'cut'
    | 'case'
    | 'compare'
    | 'pick'
    | 'measure'
    | 'scalar'
    | 'date';
  /** `fixed`, text: the length of the value as written. */
  readonly length?: number;
  /** `fixed`, text: whether all its characters are plain (`plainText`). */
  readonly plain?: boolean;
  /** `fixed`, a number: its value. */
  readonly value?: number;
  /** `ref`: the id of the column. */
  readonly ref?: string;
  /**
   * `cut`: which argument says how many characters are taken. `pick`: how many of the first
   * arguments are read; the others are passed on.
   */
  readonly at?: number;
  readonly args: readonly FormulaShape[];
}

/**
 * How long the values of a column are: the longest of them, and all of them together. `plain`:
 * as far as is known, all their characters are plain (`plainText`); left out when not known.
 */
export interface FormulaSize {
  readonly longest: number;
  readonly total: number;
  readonly plain?: boolean;
}

/** The longest text the grid keeps for a calculated cell. */
export const MAX_RESULT_LENGTH = 32_767;
/** What a number, a date or a yes/no counts as when it is read. */
export const SCALAR_LENGTH = 8;
/** Reading a date and counting in calendar months costs about this many plain steps. */
export const DATE_STEPS = 100;
/**
 * Changing the case of a character costs this many steps when the text is not plain. Measured
 * a character: 5 to 7 ns for Cyrillic and Greek text and for emoji, 2 to 3 for Chinese and
 * Japanese, and 10 to 22 for text made only of the few letters that become two or three.
 */
export const CASE_STEPS = 4;
/**
 * Changing the case of a plain character costs one step. Measured a character: 0.5 to 0.9 ns
 * for unaccented Latin text, 1.5 to 3 with accents and `ß`, 5 to 6 for text made only of `ÿ`
 * and `µ`.
 */
export const PLAIN_CASE_STEPS = 1;
/**
 * What a cell of text costs besides its characters: 16 bytes for the text and its place in the
 * column, and as many steps to make and keep it. A column of a million short texts is mostly
 * this.
 */
export const CELL_TEXT = 16;

/**
 * Whether text is plain: no character beyond U+00FF. Such text is kept a byte a character
 * where other text takes two, and its case changes in about a nanosecond a character
 * (`PLAIN_CASE_STEPS`). For text that is kept a byte a character the engine answers without
 * reading it.
 */
export function plainText(text: string): boolean {
  return !/[\u0100-\uffff]/.test(text);
}

/**
 * Every function of the formula language, and its operators: what each reads beyond the one
 * step of its call, and how long its result can be. Reading text costs a step for each of its
 * characters; the steps its arguments take to be computed are theirs and counted in any case.
 * A column that stores text costs, besides, a step and a byte (two when it is not plain) for
 * each character it keeps, and `CELL_TEXT` of both for each cell (`formulaColumnCost`).
 *
 * | Function                     | Kind      | Reads                                            | Result at most                              |
 * | ---------------------------- | --------- | ------------------------------------------------ | ------------------------------------------- |
 * | `ROUND` `FLOOR` `CEIL` `ABS` | `scalar`  | its arguments, as numbers                        | a number (`SCALAR_LENGTH`)                  |
 * | `MIN` `MAX`                  | `scalar`  | every argument, as a number                      | a number                                    |
 * | `IF`                         | `pick`    | the condition                                    | the longer of the two other arguments       |
 * | `COALESCE`                   | `pick`    | nothing: it takes the first that is not blank    | the longest argument                        |
 * | `LEN` `ISBLANK`              | `measure` | nothing: the length of text is known             | a number, yes or no                         |
 * | `LOWER` `UPPER`              | `case`    | its text, `CASE_STEPS` a character (`PLAIN_CASE_STEPS` when it is plain) | its text (three times that for the few letters that grow, see `DOCUMENT_FORMULA_TEXT`) |
 * | `TRIM`                       | `same`    | its text                                         | its text                                    |
 * | `CONCAT`                     | `concat`  | every argument, which it copies                  | all arguments together, `MAX_RESULT_LENGTH` |
 * | `LEFT` `RIGHT`               | `cut`     | the count, and the piece it takes, which it copies | the count when that is a number written in the formula (1 when left out), and never more than its text |
 * | `MID`                        | `cut`     | start and count, and the piece, which it copies  | the same, by its third argument             |
 * | `YEAR` `MONTH` `DAY`         | `date`    | its argument, and `DATE_STEPS` for the call      | a number                                    |
 * | `DATEDIFF`                   | `date`    | its arguments, and `DATE_STEPS` for the call     | a number                                    |
 * | `=` `<>` `<` `<=` `>` `>=`   | `compare` | both sides, at the cost of a change of case: text is compared in small letters | yes or no     |
 * | `+` `-` `*` `/` `%` `^`      | `scalar`  | both sides, as numbers                           | a number                                    |
 * | `AND` `OR` `NOT`             | `scalar`  | its sides, as yes or no                          | yes or no                                   |
 */
export const FORMULA_FUNCTIONS: ReadonlyMap<
  string,
  { readonly kind: FormulaShape['kind']; readonly at?: number }
> = new Map([
  ['ROUND', { kind: 'scalar' }],
  ['FLOOR', { kind: 'scalar' }],
  ['CEIL', { kind: 'scalar' }],
  ['ABS', { kind: 'scalar' }],
  ['MIN', { kind: 'scalar' }],
  ['MAX', { kind: 'scalar' }],
  ['IF', { kind: 'pick', at: 1 }],
  ['COALESCE', { kind: 'pick', at: 0 }],
  ['LEN', { kind: 'measure' }],
  ['ISBLANK', { kind: 'measure' }],
  ['LOWER', { kind: 'case' }],
  ['UPPER', { kind: 'case' }],
  ['TRIM', { kind: 'same' }],
  ['CONCAT', { kind: 'concat' }],
  ['LEFT', { kind: 'cut', at: 1 }],
  ['RIGHT', { kind: 'cut', at: 1 }],
  ['MID', { kind: 'cut', at: 2 }],
  ['YEAR', { kind: 'date' }],
  ['MONTH', { kind: 'date' }],
  ['DAY', { kind: 'date' }],
  ['DATEDIFF', { kind: 'date' }],
]);

/** The shape of a call of a function. A name that is not in the table reads all it is given. */
export function formulaCall(name: string, args: readonly FormulaShape[]): FormulaShape {
  const known = FORMULA_FUNCTIONS.get(name);
  if (!known) return { kind: 'concat', args };
  return known.at === undefined
    ? { kind: known.kind, args }
    : { kind: known.kind, at: known.at, args };
}

/** The operators that compare their sides. */
const COMPARISONS: readonly string[] = ['=', '<>', '!=', '<', '<=', '>', '>='];

/** The shape of an operator between two sides. */
export function formulaOperator(op: string, args: readonly FormulaShape[]): FormulaShape {
  return { kind: COMPARISONS.includes(op) ? 'compare' : 'scalar', args };
}

/** The shape of text written in a formula. */
export function formulaText(text: string): FormulaShape {
  return { kind: 'fixed', length: text.length, plain: plainText(text), args: [] };
}

/** The shape of a number written in a formula. */
export function formulaNumber(value: number): FormulaShape {
  return { kind: 'fixed', value, args: [] };
}

/**
 * The steps of work the grid computes for the calculated columns of one grid, over all rows.
 * Over a million rows a step measured between 0.7 ns (comparisons, `YEAR`, case and trimming
 * of plain text; arithmetic on number columns 1.0) and 6 ns (numbers and dates read from text
 * 3 to 4, short text results 3 to 6; 9 for the case of text made only of letters that become
 * three), so a set at the bound is between seven seconds and a minute of work in the
 * background, and a set that would take longer is refused.
 */
export const GRID_FORMULA_STEPS = 10_000_000_000;
/**
 * The memory the text of the calculated columns of one grid may take, in bytes as
 * `formulaColumnCost` counts them (2^30): a byte for a plain character, two for any other, and
 * `CELL_TEXT` for every cell. Measured, the memory of the page grows by about a byte for each
 * (0.9 to 1.3), and the grid holds the text itself against the same number while it computes.
 */
export const GRID_FORMULA_TEXT = 1_073_741_824;
/**
 * The steps one row of one calculated column may take (2^21): a formula is computed a row at a
 * time between pauses, so this is the longest a page waits for it. A row at the bound measured
 * 12 ms with the slowest text there is (a change of case, or a comparison, of half a million
 * letters that each become two or three; 20 ms by the slowest step measured anywhere), and 2
 * to 8 ms otherwise: below the 50 ms a page may be kept busy. It takes a formula that reads
 * about two million characters for one row to go over.
 */
export const GRID_FORMULA_ROW_STEPS = 2_097_152;
/**
 * The steps of work the calculated columns of an agent document may take over its rows: a
 * twentieth of the grid's. Over the 5,000 rows a document carries a step measured 0.3 to 3.5 ns
 * (5 to 9 for the case of text made only of letters that become three), so this is 0.15 to 1.8
 * seconds of work and at most about four, done between pauses after the rows are painted.
 */
export const DOCUMENT_FORMULA_STEPS = 500_000_000;
/**
 * The memory the text of the calculated columns of an agent document may take by the estimate
 * (2^27, an eighth of `GRID_FORMULA_TEXT`). The grid holds the text itself against its own
 * bound, and text can be three times what the estimate takes it for (a letter can become three
 * when its case changes, and a number counts 8 characters and is written with up to 24): a
 * document within this bound is within the grid's whatever its text is.
 */
export const DOCUMENT_FORMULA_TEXT = 134_217_728;

/** The size of a number, date or yes/no column of `rows` rows. */
export function scalarSize(rows: number): FormulaSize {
  return { longest: SCALAR_LENGTH, total: SCALAR_LENGTH * rows, plain: true };
}

/** What a formula takes and gives: steps of work, and the size of its results. */
export interface FormulaWork {
  readonly steps: number;
  readonly longest: number;
  readonly total: number;
  readonly plain: boolean;
}

/**
 * The work a formula takes over `rows` rows, and what it produces. `sizeOf` gives the size of
 * a column by id. With `rows` 1 and sizes whose total is their longest value, the steps are
 * those of one row of the longest values; sizes without `plain` then count every change of case
 * at its slowest, which makes the steps of a row an upper bound whatever the text is.
 */
export function formulaWork(
  shape: FormulaShape,
  rows: number,
  sizeOf: (ref: string) => FormulaSize,
): FormulaWork {
  if (shape.kind === 'fixed') {
    if (shape.length === undefined) {
      return { steps: rows, longest: SCALAR_LENGTH, total: SCALAR_LENGTH * rows, plain: true };
    }
    return {
      steps: rows,
      longest: shape.length,
      total: shape.length * rows,
      plain: shape.plain === true,
    };
  }
  if (shape.kind === 'ref') {
    const size = sizeOf(shape.ref === undefined ? '' : shape.ref);
    return { steps: rows, longest: size.longest, total: size.total, plain: size.plain === true };
  }
  const at = shape.at === undefined ? 0 : shape.at;
  let steps = (shape.kind === 'date' ? DATE_STEPS : 1) * rows;
  let sumLongest = 0;
  let sumTotal = 0;
  let longest = 0;
  let plain = true;
  let first: FormulaWork | undefined;
  for (let index = 0; index < shape.args.length; index++) {
    const part = formulaWork(shape.args[index], rows, sizeOf);
    steps += part.steps;
    if (index === 0) first = part;
    if (shape.kind === 'measure') continue;
    if (shape.kind === 'pick') {
      // The first `at` arguments are read; one of the others is the result.
      if (index < at) {
        steps += part.total;
        continue;
      }
    } else if (shape.kind === 'cut') {
      // The text is not read; the numbers that say where to cut are.
      if (index > 0) steps += part.total;
      continue;
    } else if (shape.kind === 'case' || shape.kind === 'compare') {
      steps += part.total * (part.plain ? PLAIN_CASE_STEPS : CASE_STEPS);
    } else {
      steps += part.total;
    }
    sumLongest += part.longest;
    sumTotal += part.total;
    if (part.longest > longest) longest = part.longest;
    if (!part.plain) plain = false;
  }
  if (shape.kind === 'concat') {
    const joined = Math.min(sumLongest, MAX_RESULT_LENGTH);
    return { steps, longest: joined, total: Math.min(sumTotal, joined * rows), plain };
  }
  if (shape.kind === 'same' || shape.kind === 'case') {
    if (!first) return { steps, longest: 0, total: 0, plain: true };
    return { steps, longest: first.longest, total: first.total, plain: first.plain };
  }
  if (shape.kind === 'cut') {
    if (!first) return { steps, longest: 0, total: 0, plain: true };
    // As many characters as the count says when it is a number written in the formula (one
    // when it is left out); a count that is computed can be anything up to the whole text.
    const count = shape.args[at];
    let most = first.longest;
    if (!count) most = Math.min(most, 1);
    else if (count.kind === 'fixed' && count.value !== undefined && count.value >= 0) {
      most = Math.min(most, Math.floor(count.value));
    }
    const total = Math.min(first.total, most * rows);
    // The piece is copied, so that it does not keep the text it was cut from.
    return { steps: steps + total, longest: most, total, plain: first.plain };
  }
  if (shape.kind === 'pick') {
    return { steps, longest, total: Math.min(sumTotal, longest * rows), plain };
  }
  return { steps, longest: SCALAR_LENGTH, total: SCALAR_LENGTH * rows, plain: true };
}

/** What one calculated column of a set costs, as `formulaBudget` counts it. */
export interface FormulaColumnCost {
  /**
   * Steps over all rows: the formula's, plus one for every character of its result and, for a
   * column that stores text, `CELL_TEXT` for every row.
   */
  readonly steps: number;
  /**
   * What the text of its results takes in memory over all rows, in bytes: one for a plain
   * character, two for any other, and `CELL_TEXT` for every row. 0 for a column that stores
   * numbers.
   */
  readonly text: number;
  /** Steps for one row of the longest values (`formulaWork` with `rows` 1); 0 when not counted. */
  readonly row: number;
  /** The columns of the same set it reads, by their index in the set. */
  readonly reads: readonly number[];
}

/**
 * The cost of a column from the work of its formula over `rows` rows (`work`) and over one row
 * of the longest values (`row`). `text`: whether the column stores text.
 */
export function formulaColumnCost(
  work: FormulaWork,
  row: FormulaWork,
  rows: number,
  text: boolean,
  reads: readonly number[],
): FormulaColumnCost {
  return {
    steps: work.steps + work.total + (text ? CELL_TEXT * rows : 0),
    text: text ? work.total * (work.plain ? 1 : 2) + CELL_TEXT * rows : 0,
    row: row.steps,
    reads,
  };
}

/**
 * Why a column is not computed. `row`: one row of it takes more steps than allowed. `work`: with
 * it the set takes more steps than allowed. `text`: with it the set holds more text than
 * allowed. `reads`: it reads a column that is not computed.
 */
export type FormulaVerdict = 'ok' | 'row' | 'work' | 'text' | 'reads';

/** The bounds a set of calculated columns is held against. */
export interface FormulaLimits {
  readonly steps: number;
  readonly text: number;
  readonly row: number;
}

/** The bounds of the grid. */
export const GRID_FORMULA_LIMITS: FormulaLimits = {
  steps: GRID_FORMULA_STEPS,
  text: GRID_FORMULA_TEXT,
  row: GRID_FORMULA_ROW_STEPS,
};

/**
 * Which columns of a set are computed. The columns are counted in the order given (the order
 * they are computed in: a column after the ones it reads); one whose row is over the bound, or
 * that would take the steps or the text of the columns accepted so far over a bound, is refused
 * and not counted, and so is every column that reads a refused one. A column after a refused
 * one is accepted when it fits.
 */
export function formulaBudget(
  columns: readonly FormulaColumnCost[],
  limits: FormulaLimits = GRID_FORMULA_LIMITS,
): FormulaVerdict[] {
  const verdicts: FormulaVerdict[] = [];
  let steps = 0;
  let text = 0;
  for (let index = 0; index < columns.length; index++) {
    const column = columns[index];
    let verdict: FormulaVerdict = 'ok';
    for (let k = 0; k < column.reads.length; k++) {
      const read = column.reads[k];
      if (read >= 0 && read < index && verdicts[read] !== 'ok') verdict = 'reads';
    }
    if (verdict === 'ok') {
      if (column.row > limits.row) verdict = 'row';
      else if (steps + column.steps > limits.steps) verdict = 'work';
      else if (text + column.text > limits.text) verdict = 'text';
    }
    if (verdict === 'ok') {
      steps += column.steps;
      text += column.text;
    }
    verdicts.push(verdict);
  }
  return verdicts;
}
