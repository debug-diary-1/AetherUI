import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { renderAgentUi, validateAgentUi } from '../src/index';
import type { AgentUiAction } from '../src/index';

defineAeGrid();

/**
 * The validator and the grid estimate what a formula costs with the same file
 * (`formula-cost.ts`, in both packages). These tests give generated documents to both and
 * compare the answers: the validator must never accept calculated columns the grid then
 * refuses to compute (`too-expensive`).
 */
describe('@aetherui-kit/agent with <ae-grid>: the cost of formulas', () => {
  let surface: HTMLElement;

  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:1000px;height:400px';
    document.body.append(surface);
  });

  afterEach(() => surface.remove());

  type Props = { columns: Record<string, unknown>[]; data: unknown };

  const list = <T>(length: number, item: (index: number) => T): T[] =>
    Array.from({ length }, (_, i) => item(i));
  const documentOf = (props: Props) => ({
    version: '1',
    root: { component: 'ae-grid', props: { ariaLabel: 'Generated', ...props } },
  });

  /** A small deterministic generator (mulberry32), so a failure can be reproduced. */
  const randomOf = (seed: number) => {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const below = (random: () => number, count: number) => Math.floor(random() * count);
  const pick = <T>(random: () => number, values: readonly T[]): T =>
    values[below(random, values.length)];

  /**
   * Whether the validator refuses the formulas of a document. Any other issue is a mistake of
   * the generator, not an answer.
   */
  function refusedByValidator(props: Props): boolean {
    const result = validateAgentUi(documentOf(props));
    if (result.ok) return false;
    const issues = result.issues.map((issue) => `${issue.code} ${issue.path}`);
    expect(issues, JSON.stringify(props.columns)).to.have.length(1);
    expect(issues[0]).to.match(/^limit-exceeded \$\.root\.props\.columns\[\d+\]\.formula$/);
    return true;
  }

  /** Whether the grid, given the same columns and rows, refuses to compute a column. */
  async function refusedByGrid(props: Props): Promise<boolean> {
    const element = document.createElement('ae-grid') as AeGrid;
    element.ariaLabel = 'Generated';
    element.columns = props.columns as AeGrid['columns'];
    element.data = props.data as AeGrid['data'];
    surface.append(element);
    // The grid lists its issues only once nothing is being measured or computed.
    await element.whenIdle();
    const refused = element.formulaIssues.some((issue) => issue.code === 'too-expensive');
    element.remove();
    return refused;
  }

  /**
   * Calculated columns over the data columns `t` (text) and `n` (numbers in a column without
   * a type): text joined end to end, read again through nested functions. `texts` are the
   * columns that read as text; a later column mostly reads the latest of them, so that the
   * text grows from column to column.
   */
  function calculated(random: () => number, count: number): Record<string, unknown>[] {
    const columns: Record<string, unknown>[] = [];
    const texts = ['t', 'n'];
    const source = () => (random() < 0.75 ? texts[texts.length - 1] : pick(random, texts));
    for (let index = 0; index < count; index += 1) {
      const id = `c${index}`;
      // The first column joins text, and often the second joins that again.
      if (index === 0 || random() < (index === 1 ? 0.6 : 0.2)) {
        let formula = '';
        for (let parts = 4 + below(random, 21); formula === '' || formula.length > 1000; parts--) {
          const joined = list(parts, () =>
            random() < 0.15 ? `"${'y'.repeat(below(random, 40))}"` : `[${source()}]`,
          );
          formula = `CONCAT(${joined.join(',')})`;
        }
        columns.push({ id, type: 'text', formula });
        texts.push(id);
        continue;
      }
      let inner = `[${source()}]`;
      for (let depth = 2 + below(random, 7); depth > 0; depth -= 1) {
        inner = `${pick(random, ['UPPER', 'UPPER', 'LOWER', 'LOWER', 'TRIM'])}(${inner})`;
      }
      if (random() < 0.3) {
        columns.push({ id, type: 'text', formula: inner });
        texts.push(id);
      } else if (random() < 0.5) {
        columns.push({ id, formula: `LEN(${inner})` });
      } else {
        columns.push({ id, formula: `IF(LEN(${inner}) > 3, YEAR([t]), [n] * 2)` });
      }
    }
    return columns;
  }

  const NUMBERS = [12345678, 0.1234567890123456, 1234567890.12345];

  it('holds one row of a formula against the bound of the grid, with the same answer', async function () {
    this.timeout(120_000);
    // A few rows of text of at least 8 characters: what the validator takes the rows to hold
    // is then what the grid measures, and all rows together stay far below the budget of a
    // document. The two answers must be the same, both ways.
    const random = randomOf(20240607);
    let refused = 0;
    let accepted = 0;
    for (let round = 0; round < 70; round += 1) {
      const rows = 1 + below(random, 4);
      const longest = pick(random, [60, 500, 1200, 2000, 2000]);
      const number = pick(random, NUMBERS);
      const props: Props = {
        columns: [{ id: 't' }, { id: 'n' }, ...calculated(random, 3 + below(random, 4))],
        data: list(rows, (index) => ({
          t: 'x'.repeat(index === 0 ? longest : 8 + below(random, longest - 7)),
          n: number,
        })),
      };
      const byValidator = refusedByValidator(props);
      const byGrid = await refusedByGrid(props);
      expect(byValidator, `round ${round}: ${JSON.stringify(props.columns)}`).to.equal(byGrid);
      if (byGrid) refused += 1;
      else accepted += 1;
    }
    // Both answers occur often enough for the comparison to mean something.
    expect(refused, 'refused by both').to.be.greaterThan(15);
    expect(accepted, 'accepted by both').to.be.greaterThan(15);
  });

  it('reads the same lengths as the grid where a shorter reading would let a document through', async () => {
    const join = (count: number, id: string) => `CONCAT(${list(count, () => `[${id}]`).join(',')})`;
    const cases: Array<[string, Props, boolean]> = [
      // A number in a column without a type is as long as it is written: 18 characters, so
      // fifty of them joined fifty times over reach the longest text a cell keeps, and five
      // changes of case over that are more than a row may take. Counted as 8 characters, the
      // same columns would pass.
      [
        'numbers in a text column',
        {
          columns: [
            { id: 'n' },
            { id: 'a', type: 'text', formula: join(50, 'n') },
            { id: 'b', type: 'text', formula: join(50, 'a') },
            { id: 'c', formula: 'LEN(UPPER(UPPER(UPPER(UPPER(UPPER([b]))))))' },
          ],
          data: [{ n: 0.1234567890123456 }],
        },
        true,
      ],
      [
        'the same over numbers of 8 digits',
        {
          columns: [
            { id: 'n' },
            { id: 'a', type: 'text', formula: join(50, 'n') },
            { id: 'b', type: 'text', formula: join(50, 'a') },
            { id: 'c', formula: 'LEN(UPPER(UPPER(UPPER(UPPER(UPPER([b]))))))' },
          ],
          data: [{ n: 12345678 }],
        },
        false,
      ],
      // Text written in the formula counts with its length: 900 characters thirty-six times
      // over, then five changes of case.
      [
        'text written in the formula',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: `CONCAT("${'y'.repeat(900)}", [t])` },
            { id: 'b', type: 'text', formula: join(36, 'a') },
            { id: 'c', formula: 'LEN(UPPER(UPPER(UPPER(UPPER(UPPER([b]))))))' },
          ],
          data: [{ t: 'x' }],
        },
        true,
      ],
      [
        'the same with a short text in the formula',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: 'CONCAT("y", [t])' },
            { id: 'b', type: 'text', formula: join(36, 'a') },
            { id: 'c', formula: 'LEN(UPPER(UPPER(UPPER(UPPER(UPPER([b]))))))' },
          ],
          data: [{ t: 'x' }],
        },
        false,
      ],
      // A calculated column without a type holds numbers, however long the text its formula
      // joins: reading it costs next to nothing.
      [
        'a calculated column without a type',
        {
          columns: [
            { id: 't' },
            { id: 'a', formula: join(16, 't') },
            { id: 'c', formula: `LEN(${'UPPER('.repeat(40)}[a]${')'.repeat(40)})` },
          ],
          data: [{ t: 'x'.repeat(2000) }],
        },
        false,
      ],
      // Four changes of case over 32,000 characters fit in a row, five do not.
      [
        'four changes of case',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: join(16, 't') },
            { id: 'c', formula: 'LEN(UPPER(LOWER(UPPER(LOWER([a])))))' },
          ],
          data: [{ t: 'x'.repeat(2000) }],
        },
        false,
      ],
      [
        'five changes of case',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: join(16, 't') },
            { id: 'c', formula: 'LEN(UPPER(LOWER(UPPER(LOWER(UPPER([a]))))))' },
          ],
          data: [{ t: 'x'.repeat(2000) }],
        },
        true,
      ],
      // Operators read what they join: a sum of 65 columns of 32,000 characters takes
      // 64,003 + 63 * 32,010 = 2,080,633 steps for a row, and one more part goes over.
      [
        'a sum of 65 long texts',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: join(16, 't') },
            { id: 'c', formula: list(65, () => '[a]').join('+') },
          ],
          data: [{ t: 'x'.repeat(2000) }],
        },
        false,
      ],
      [
        'a sum of 66 long texts',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: join(16, 't') },
            { id: 'c', formula: list(66, () => '[a]').join('+') },
          ],
          data: [{ t: 'x'.repeat(2000) }],
        },
        true,
      ],
      // The same as columns of values.
      [
        'five changes of case, rows given as columns',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: join(16, 't') },
            { id: 'c', formula: 'LEN(UPPER(LOWER(UPPER(LOWER(UPPER([a]))))))' },
          ],
          data: { columns: { t: ['x'.repeat(2000), 'short'] } },
        },
        true,
      ],
    ];
    for (const [label, props, refused] of cases) {
      expect(refusedByValidator(props), `validator: ${label}`).to.equal(refused);
      expect(await refusedByGrid(props), `grid: ${label}`).to.equal(refused);
    }
  });

  it('counts comparisons, signs, NOT, AND and OR as the grid does', async function () {
    this.timeout(120_000);
    // Each term reads [a], 32,000 characters, once or twice; more and more of them are joined
    // until one row is more than the grid computes. Wherever that is, both must say so.
    const terms = ['[a] = [a]', '-[a] > 1', 'NOT [a] <> "x"', '+[a] <= [a]', '[a] % 2 >= 1'];
    const formulaOf = (count: number) =>
      list(count, (index) => {
        const term = terms[index % terms.length];
        return index === 0 ? term : `${index % 2 === 1 ? 'AND' : 'OR'} ${term}`;
      }).join(' ');
    const answers: boolean[] = [];
    for (let count = 30; count <= 60; count += 2) {
      const props: Props = {
        columns: [
          { id: 't' },
          { id: 'a', type: 'text', formula: `CONCAT(${list(16, () => '[t]').join(',')})` },
          { id: 'c', formula: formulaOf(count) },
        ],
        data: [{ t: 'x'.repeat(2000) }],
      };
      const byValidator = refusedByValidator(props);
      expect(byValidator, `${count} terms`).to.equal(await refusedByGrid(props));
      answers.push(byValidator);
    }
    // The bound is crossed once, somewhere inside the series.
    expect(answers[0], 'the shortest').to.equal(false);
    expect(answers[answers.length - 1], 'the longest').to.equal(true);
    expect(answers.join(',')).to.equal([...answers].sort().join(','));
  });

  it('accepts no formulas over many rows that the grid refuses to compute', async function () {
    this.timeout(240_000);
    // Many rows, one of them long; numbers and dates among the text; rows as objects or as
    // columns of values. The budget of a document is a twentieth of what the grid computes,
    // so here the validator refuses far more than the grid would: what it accepts, the grid
    // must compute.
    const random = randomOf(77);
    let accepted = 0;
    let refused = 0;
    for (let round = 0; round < 60; round += 1) {
      const rows = pick(random, [40, 300, 1200, 5000, 5000]);
      const longest = pick(random, [12, 80, 400, 2000, 2000]);
      const number = pick(random, NUMBERS);
      const long = below(random, rows);
      const text = (index: number) => (index === long ? 'x'.repeat(longest) : `row ${index}`);
      const everyday = [
        { id: 'p', type: 'number' },
        { id: 'd', type: 'date' },
        { id: 'net', formula: '[p] * [n] * 1.2' },
        { id: 'year', formula: 'YEAR([d])' },
        {
          id: 'name',
          type: 'text',
          formula: 'CONCAT(UPPER(LEFT([t], 1)), LOWER(MID([t], 2, 40)))',
        },
        { id: 'big', type: 'text', formula: 'IF([net] > 100, "large", "small")' },
      ];
      const props: Props = {
        columns: [
          { id: 't' },
          { id: 'n' },
          ...everyday.slice(0, below(random, everyday.length + 1)),
          ...(random() < 0.8 ? calculated(random, 4 + below(random, 6)) : []),
        ],
        data:
          random() < 0.5
            ? list(rows, (index) => ({ t: text(index), n: number, p: index % 90, d: '2024-03-01' }))
            : {
                columns: {
                  t: list(rows, text),
                  n: list(rows, () => number),
                  p: list(rows, (index) => index % 90),
                  d: list(rows, () => '2024-03-01'),
                },
              },
      };
      if (refusedByValidator(props)) {
        refused += 1;
        continue;
      }
      accepted += 1;
      expect(
        await refusedByGrid(props),
        `round ${round}: ${JSON.stringify(props.columns)}`,
      ).to.equal(false);
    }
    expect(accepted, 'accepted').to.be.greaterThan(15);
    expect(refused, 'refused').to.be.greaterThan(10);
  });

  /** 5,000 notes, and `count` columns that put them in capitals. */
  const shouting = (count: number, note: (row: number) => string): Props => ({
    columns: [
      { id: 'id' },
      { id: 'note' },
      ...list(count, (index) => ({ id: `shout${index}`, type: 'text', formula: 'UPPER([note])' })),
    ],
    data: list(5000, (row) => ({ id: `r${row}`, note: note(row) })),
  });
  const firstIssue = (props: Props): string => {
    const result = validateAgentUi(documentOf(props));
    return result.ok ? '' : `${result.issues[0].path}: ${result.issues[0].message}`;
  };

  it('accepts ordinary documents, which the grid computes, up to the budget of a document', async function () {
    this.timeout(120_000);
    // UPPER([note]) over 5,000 notes of 400 characters: a step for the column and one for the
    // call, sixteen for a character read and one for a character of the result, in every row:
    // 5,000 * (2 + 17 * 400) = 34,010,000 steps a column. Three such columns are an ordinary
    // document; fourteen are 476,140,000 steps, and the fifteenth goes over 500,000,000.
    // Over notes of 150 characters a column is 12,760,000 steps: 39 fit, the 40th does not.
    const long = (row: number) =>
      `${'A note of some length. '.repeat(18).slice(0, 394)}${100000 + row}`;
    const short = (row: number) => long(row).slice(-150);
    for (const [label, note, usual, most] of [
      ['notes of 400 characters', long, 3, 14],
      ['notes of 150 characters', short, 8, 39],
    ] as const) {
      for (const count of [usual, most]) {
        const props = shouting(count, note);
        expect(refusedByValidator(props), `validator: ${count} columns, ${label}`).to.equal(false);
        expect(await refusedByGrid(props), `grid: ${count} columns, ${label}`).to.equal(false);
      }
      // One column more is refused by the validator, and it names that column. The grid's own
      // bound is twenty times the budget of a document: given the same columns, it computes them.
      const over = shouting(most + 1, note);
      expect(firstIssue(over), label).to.match(
        new RegExp(
          `^\\$\\.root\\.props\\.columns\\[${most + 2}\\]\\.formula: The calculated columns of a document take at most 500,000,000 steps over all its rows `,
        ),
      );
      expect(refusedByValidator(over), `validator: ${most + 1} columns, ${label}`).to.equal(true);
      expect(await refusedByGrid(over), `grid: ${most + 1} columns, ${label}`).to.equal(false);
    }
    // A name in capitals in every one of the 64 calculated columns a document may have.
    const names: Props = {
      columns: [
        { id: 'customer' },
        ...list(64, (index) => ({ id: `c${index}`, type: 'text', formula: 'UPPER([customer])' })),
      ],
      data: list(5000, (row) => ({ customer: `Customer ${row} of Example Ltd` })),
    };
    expect(refusedByValidator(names)).to.equal(false);
    expect(await refusedByGrid(names)).to.equal(false);
  });

  it('holds a third of the text the grid holds, because text can be three times its estimate', async function () {
    this.timeout(120_000);
    // The estimate takes text in capitals for as long as it was, and "ΐ" is three characters
    // in capitals: 400 of them are 2,000,000 characters a column by the estimate over 5,000
    // rows and 6,000,000 in the grid, which counts the text itself against 134,217,728. A
    // column that only shows another one costs next to nothing, so the text is what stops
    // these: 22 text columns are 44,000,000 characters by the estimate and 132,000,000 in the
    // grid; the 23rd is refused by both.
    const growing = (copies: number): Props => ({
      columns: [
        { id: 't' },
        { id: 'shout', type: 'text', formula: 'UPPER([t])' },
        ...list(copies, (index) => ({ id: `c${index}`, type: 'text', formula: '[shout]' })),
      ],
      data: list(5000, () => ({ t: 'ΐ'.repeat(400) })),
    });
    // A number counts 8 characters where a formula reads it and is written with up to 24:
    // fifty of them joined are 400 characters by the estimate and 1,200 in the grid.
    const written = (copies: number): Props => ({
      columns: [
        { id: 'n' },
        { id: 'a', formula: '[n] * 1' },
        { id: 'joined', type: 'text', formula: `CONCAT(${list(50, () => '[a]').join(',')})` },
        ...list(copies, (index) => ({ id: `c${index}`, type: 'text', formula: '[joined]' })),
      ],
      data: list(5000, () => ({ n: -1.2345678901234567e-100 })),
    });
    for (const [label, build, first] of [
      ['case', growing, 2],
      ['numbers', written, 3],
    ] as const) {
      expect(refusedByValidator(build(21)), `validator: 22 text columns, ${label}`).to.equal(false);
      expect(await refusedByGrid(build(21)), `grid: 22 text columns, ${label}`).to.equal(false);
      expect(firstIssue(build(22)), label).to.match(
        new RegExp(
          `^\\$\\.root\\.props\\.columns\\[${first + 21}\\]\\.formula: The calculated columns of a document hold at most 44,739,242 characters of text `,
        ),
      );
      expect(refusedByValidator(build(22)), `validator: 23 text columns, ${label}`).to.equal(true);
      expect(await refusedByGrid(build(22)), `grid: 23 text columns, ${label}`).to.equal(true);
    }
  });

  it('adds up the text the rows hold instead of taking every row for the longest', async function () {
    this.timeout(60000);
    // 5,000 rows of a short note, one of them 2,000 characters long. Fifteen columns change
    // its case: some 100,000 characters each, not 5,000 times the longest.
    const oneLong = shouting(15, (row) => (row === 7 ? 'n'.repeat(2000) : 'a note of this size'));
    expect(refusedByValidator(oneLong)).to.equal(false);
    expect(await refusedByGrid(oneLong)).to.equal(false);
    // The same columns over 5,000 notes of 400 characters are over the budget of a document:
    // the sum is what counts, and it is the grid's sum.
    const allLong = shouting(15, () => 'n'.repeat(400));
    expect(refusedByValidator(allLong)).to.equal(true);
    expect(firstIssue(allLong)).to.match(/^\$\.root\.props\.columns\[16\]\.formula: /);
    // A cell that is empty counts as nothing and a number as it is written, never as less
    // than the grid counts for a column of numbers.
    const sparse = shouting(15, (row) => (row % 50 === 0 ? 'n'.repeat(2000) : ''));
    expect(refusedByValidator(sparse)).to.equal(false);
    expect(await refusedByGrid(sparse)).to.equal(false);
  });

  it('reports a column the grid refuses over rows the application assigned', async () => {
    // A document without rows is measured for text of an everyday length. The application
    // then assigns one very long text: the grid holds its own bounds against the rows it has,
    // does not compute the column, and says so through the action.
    const actions: AgentUiAction[] = [];
    const rendered = renderAgentUi(
      surface,
      {
        version: '1',
        root: {
          component: 'ae-grid',
          props: {
            ariaLabel: 'Notes',
            columns: [
              { id: 'note' },
              { id: 'shout', type: 'text', formula: 'UPPER(UPPER([note]))' },
              { id: 'length', formula: 'LEN([note])' },
            ],
          },
          actions: { 'ae-grid-formula-issues': 'formula-issues' },
        },
      },
      { allowedComponents: ['ae-grid'], onAction: (action) => actions.push(action) },
    );
    const element = rendered.element as AeGrid;
    element.data = [{ note: 'x'.repeat(100_000) }];
    await element.whenIdle();
    expect(element.formulaIssues.map((issue) => `${issue.columnId} ${issue.code}`)).to.eql([
      'shout too-expensive',
    ]);
    const last = actions[actions.length - 1];
    expect(last.actionId).to.equal('formula-issues');
    const detail = last.detail as { issues: Array<{ columnId: string; code: string }> };
    expect(detail.issues.map((issue) => `${issue.columnId} ${issue.code}`)).to.eql([
      'shout too-expensive',
    ]);
    expect((element.getCellElement(0, 'shout')?.textContent ?? '').trim()).to.equal('#ERROR');
    expect((element.getCellElement(0, 'length')?.textContent ?? '').trim()).to.equal('100000');
  });
});
