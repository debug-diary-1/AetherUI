/**
 * Messages of calculated columns.
 * Registered by: formulas.
 * The keys are public: `grid.messages` overrides them. See internal/messages.ts.
 */
export const formulasMessages = {
  formulaSyntax: 'The formula cannot be read',
  formulaUnknownColumn: 'The formula refers to the unknown column "{name}"',
  formulaUnknownFunction: 'The formula uses the unknown function "{name}"',
  formulaArguments: 'Wrong number of arguments for {name}',
  formulaTooLong: 'The formula is longer than 1,000 characters',
  formulaTooComplex: 'The formula has too many parts or is nested too deep',
  formulaCycle: 'The formula refers to itself, directly or through other columns',
  formulaTooDeep: 'Too many calculated columns build on one another',
  formulaTooMany: 'The grid computes at most 64 calculated columns',
  formulaDependsOnError: 'The formula reads the column "{name}", which cannot be computed',
  formulaBigInteger: 'The formula reads a column with integers beyond 2^53',
  formulaTooExpensive:
    'Over these rows the calculated columns would take too much work or hold too much text',
  formulaDivisionByZero: 'Division by zero',
  formulaWrongValue: 'A value of the wrong kind for this formula',
  formulaNotANumber: 'The result is not a number that can be shown',
  formulaReadsError: 'A cell this formula reads holds an error',
  formulaIssuesFound: '{count} calculated columns cannot be computed',
  'formulaIssuesFound#one': '{count} calculated column cannot be computed',
} as const;
