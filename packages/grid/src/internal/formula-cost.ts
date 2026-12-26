/**
 * What the formulas of calculated columns can cost, estimated from their shape before anything
 * is computed: the steps of work over all rows, and the characters of text the results hold.
 * The grid refuses a calculated column that would take a set of columns over its bounds
 * (`formulaBudget`), so no formula can keep a page busy without end or fill its memory; the
 * validator of agent documents counts the same steps against its own, smaller budget.
 *
 * The estimate is an upper bound read from the formula alone. Every value, column reference,
 * operator and function call is one step a row, plus the length of everything it reads: reading
 * text (as a number, to compare it, to change its case, to join it) takes time in proportion to
 * its length. A date function counts `DATE_STEPS` instead of one, and a change of case counts
 * every character it reads `CASE_STEPS` times. What a part produces is as long as:
 *
 * - `fixed`, a value written in the formula: its length (8 for a number or yes/no);
 * - `ref`, a column: what `sizeOf` says, the longest value and the sum over all rows;
 * - `concat`, text joined end to end: the sum of its arguments, at most `MAX_RESULT_LENGTH`;
 * - `same`, text no longer than its first argument (`TRIM`, `LEFT`, `MID`, …): that argument;
 * - `case`, its first argument in another case (`UPPER`, `LOWER`): that argument (the few
 *   letters that become several are not counted; what is kept is counted when it is stored);
 * - `pick`, one of its arguments (`IF`, `COALESCE`, `MIN`, `MAX`): the longest of them;
 * - `scalar` and `date`, a number, a date or yes/no: 8.
 *
 * Lengths are kept twice: the longest value of a row, and the total over all rows. The totals
 * are what the bounds are about, so one long value among a million short ones does not count as
 * a million long ones.
 *
 * This file has no imports and is written to exist twice, word for word: here for the grid, and
 * in `packages/agent/src` for the validator of agent documents, which must not depend on the
 * grid.
 */

/**
 * The shape of a formula: which parts make text and how long that text can get. `args` are the
 * parts a part reads, in order.
 */
export interface FormulaShape {
  readonly kind: 'fixed' | 'ref' | 'concat' | 'same' | 'case' | 'pick' | 'scalar' | 'date';
  /** `fixed`: the length of the value as written. */
  readonly length?: number;
  /** `ref`: the id of the column. */
  readonly ref?: string;
  readonly args: readonly FormulaShape[];
}

/** How long the values of a column are: the longest of them, and all of them together. */
export interface FormulaSize {
  readonly longest: number;
  readonly total: number;
}

/** The longest text the grid keeps for a calculated cell. */
export const MAX_RESULT_LENGTH = 32_767;
/** What a number, a date or a yes/no counts as when it is read. */
export const SCALAR_LENGTH = 8;
/** Reading a date and counting in calendar months costs about this many plain steps. */
export const DATE_STEPS = 100;
/**
 * Changing the case of a character costs up to this many plain steps: next to nothing for
 * unaccented Latin text, some tens of nanoseconds where a letter becomes several.
 */
export const CASE_STEPS = 16;

/**
 * The steps of work the grid computes for the calculated columns of one grid, over all rows.
 * A step is a few nanoseconds at most, so this is some seconds of work, done in the background.
 */
export const GRID_FORMULA_STEPS = 10_000_000_000;
/**
 * The characters of text the calculated columns of one grid may hold together (2^27): what a
 * page can keep without strain, with the copies its Worker needs (a quarter of a gigabyte in
 * the page when no character fits in a byte).
 */
export const GRID_FORMULA_TEXT = 134_217_728;
/**
 * The steps one row of one calculated column may take (2^21): a formula is computed a row at a
 * time between pauses, so this is the longest a page waits for it. A step measures between a
 * fraction of a nanosecond and five nanoseconds (the slowest: reading long text as a number),
 * so a row stays far below the 50 ms a page may be kept busy. It takes a formula that reads
 * about two million characters for one row to go over.
 */
export const GRID_FORMULA_ROW_STEPS = 2_097_152;
/**
 * The steps of work the calculated columns of an agent document may take over its rows: a
 * twentieth of the grid's. Over 5,000 rows a step measured from 0.05 ns (case and joins of
 * long Latin text) to 5 ns (arithmetic, dates, digits read as numbers), so this is a tenth of
 * a second of work for ordinary text and about three seconds at most, done between pauses.
 */
export const DOCUMENT_FORMULA_STEPS = 500_000_000;
/**
 * The characters of text the calculated columns of an agent document may hold by the estimate:
 * a third of `GRID_FORMULA_TEXT`, which the grid holds against the text itself. Text can be
 * three times what the estimate takes it for: a letter can become three when its case changes,
 * and a number counts 8 characters and is written with up to 24.
 */
export const DOCUMENT_FORMULA_TEXT = 44_739_242;

/** The size of a number, date or yes/no column of `rows` rows. */
export function scalarSize(rows: number): FormulaSize {
  return { longest: SCALAR_LENGTH, total: SCALAR_LENGTH * rows };
}

/**
 * An upper bound of the work a formula takes over `rows` rows, and of what it produces.
 * `sizeOf` gives the size of a column by id. With `rows` 1 and sizes whose total is their
 * longest value, the steps are those of one row of the longest values.
 */
export function formulaWork(
  shape: FormulaShape,
  rows: number,
  sizeOf: (ref: string) => FormulaSize,
): { steps: number; longest: number; total: number } {
  if (shape.kind === 'fixed') {
    const longest = shape.length === undefined ? SCALAR_LENGTH : shape.length;
    return { steps: rows, longest, total: longest * rows };
  }
  if (shape.kind === 'ref') {
    const size = sizeOf(shape.ref === undefined ? '' : shape.ref);
    return { steps: rows, longest: size.longest, total: size.total };
  }
  let steps = (shape.kind === 'date' ? DATE_STEPS : 1) * rows;
  let sumLongest = 0;
  let sumTotal = 0;
  let longest = 0;
  let first: FormulaSize = { longest: 0, total: 0 };
  for (let index = 0; index < shape.args.length; index++) {
    const part = formulaWork(shape.args[index], rows, sizeOf);
    steps += part.steps + part.total * (shape.kind === 'case' ? CASE_STEPS : 1);
    sumLongest += part.longest;
    sumTotal += part.total;
    if (part.longest > longest) longest = part.longest;
    if (index === 0) first = part;
  }
  if (shape.kind === 'concat') {
    const joined = Math.min(sumLongest, MAX_RESULT_LENGTH);
    return { steps, longest: joined, total: Math.min(sumTotal, joined * rows) };
  }
  if (shape.kind === 'same' || shape.kind === 'case') {
    return { steps, longest: first.longest, total: first.total };
  }
  if (shape.kind === 'pick') {
    return { steps, longest, total: Math.min(sumTotal, longest * rows) };
  }
  return { steps, longest: SCALAR_LENGTH, total: SCALAR_LENGTH * rows };
}

/** What one calculated column of a set costs, as `formulaBudget` counts it. */
export interface FormulaColumnCost {
  /** Steps over all rows: the formula's, plus one for every character of its result. */
  readonly steps: number;
  /** Characters of text its results hold over all rows; 0 for a column that stores numbers. */
  readonly text: number;
  /** Steps for one row of the longest values (`formulaWork` with `rows` 1); 0 when not counted. */
  readonly row: number;
  /** The columns of the same set it reads, by their index in the set. */
  readonly reads: readonly number[];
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
