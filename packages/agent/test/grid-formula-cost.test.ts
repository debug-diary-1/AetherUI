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
   * A piece cut from text. The count decides how long the piece can be, and only a number
   * written in the formula does: one with a fraction, with an exponent, with a leading zero,
   * zero, one beyond any text, none at all; and counts that are computed, which can be anything.
   */
  const CUTS: ReadonlyArray<(text: string) => string> = [
    (text) => `LEFT(${text}, 12)`,
    (text) => `RIGHT(${text}, 2.5)`,
    (text) => `MID(${text}, 2, 1e3)`,
    (text) => `LEFT(${text}, 020)`,
    (text) => `RIGHT(${text}, 0)`,
    (text) => `LEFT(${text}, 40000)`,
    (text) => `MID(${text}, 3, 5000)`,
    (text) => `LEFT(${text})`,
    (text) => `LEFT(${text}, 1+19)`,
    (text) => `RIGHT(${text}, LEN([t]))`,
    (text) => `MID(${text}, 1, [n])`,
    (text) => `LEFT(${text}, -3)`,
  ];

  /**
   * Calculated columns over the data columns `t` (text) and `n` (numbers in a column without
   * a type): text joined end to end, cut, and read again through nested functions and
   * comparisons. `texts` are the columns that read as text; a later column mostly reads the
   * latest of them, so that the text grows from column to column.
   */
  function calculated(random: () => number, count: number): Record<string, unknown>[] {
    const columns: Record<string, unknown>[] = [];
    const texts = ['n', 't'];
    const source = () => {
      const column = `[${random() < 0.75 ? texts[texts.length - 1] : pick(random, texts)}]`;
      return random() < 0.2 ? pick(random, CUTS)(column) : column;
    };
    const nested = () => {
      let inner = source();
      for (let depth = 2 + below(random, 9); depth > 0; depth -= 1) {
        inner = `${pick(random, ['UPPER', 'UPPER', 'LOWER', 'LOWER', 'TRIM'])}(${inner})`;
      }
      // A piece of text that was made in passing.
      return random() < 0.15 ? pick(random, CUTS)(inner) : inner;
    };
    for (let index = 0; index < count; index += 1) {
      const id = `c${index}`;
      // The first column joins text, and often the second joins that again.
      if (index === 0 || random() < (index === 1 ? 0.6 : 0.2)) {
        let formula = '';
        for (let parts = 8 + below(random, 17); formula === '' || formula.length > 1000; parts--) {
          const joined = list(parts, () =>
            random() < 0.15 ? `"${'y'.repeat(below(random, 40))}"` : source(),
          );
          formula = `CONCAT(${joined.join(',')})`;
        }
        columns.push({ id, type: 'text', formula });
        texts.push(id);
        continue;
      }
      if (random() < 0.3) {
        columns.push({ id, type: 'text', formula: nested() });
        texts.push(id);
        continue;
      }
      // Numbers: a long sum of one text column, which reads it once for every part;
      if (random() < 0.3) {
        const column = `[${texts[texts.length - 1]}]`;
        const formula = list(50 + below(random, 80), () => column).join('+');
        columns.push({ id, formula });
        continue;
      }
      // or lengths of changed text, comparisons of it, and sums of several.
      let formula = '';
      for (let terms = 1 + below(random, 5); formula === '' || formula.length > 1000; terms--) {
        formula = list(terms, () => {
          const kind = random();
          if (kind < 0.5) return `LEN(${nested()})`;
          if (kind < 0.75) return `IF(${nested()} <> ${source()}, 1, 0)`;
          return `IF(LEN(${nested()}) > 3, YEAR([t]), [n] * 2)`;
        }).join(' + ');
      }
      columns.push({ id, formula });
    }
    return columns;
  }

  const NUMBERS = [12345678, 0.1234567890123456, 1234567890.12345];
  /** Plain text, and text whose case costs more to change and which takes two bytes a character. */
  const LETTERS = ['x', 'x', 'ж', 'ж', 'é'];

  it('holds one row of a formula against the bound of the grid, with the same answer', async function () {
    this.timeout(120_000);
    // A few rows of text of at least 8 characters: what the validator takes the rows to hold
    // is then what the grid measures, and all rows together stay far below the budget of a
    // document. The two answers must be the same, both ways, for plain text and for text
    // whose case counts four steps a character.
    const random = randomOf(20240607);
    const refused = [0, 0];
    const accepted = [0, 0];
    for (let round = 0; round < 120; round += 1) {
      const rows = 1 + below(random, 4);
      const longest = pick(random, [60, 1200, 2000, 2000, 2000]);
      const number = pick(random, NUMBERS);
      const letter = pick(random, LETTERS);
      // (One letter of the other kind in the last row would change the answer of both.)
      const props: Props = {
        columns: [{ id: 't' }, { id: 'n' }, ...calculated(random, 3 + below(random, 4))],
        data: list(rows, (index) => ({
          t: letter.repeat(index === 0 ? longest : 8 + below(random, longest - 7)),
          n: number,
        })),
      };
      const byValidator = refusedByValidator(props);
      const byGrid = await refusedByGrid(props);
      expect(
        byValidator,
        `round ${round}, text of "${letter}": ${JSON.stringify(props.columns)}`,
      ).to.equal(byGrid);
      const kind = letter === 'ж' ? 1 : 0;
      if (byGrid) refused[kind] += 1;
      else accepted[kind] += 1;
    }
    // Both answers occur often enough, for either kind of text, for the comparison to mean
    // something.
    // eslint-disable-next-line no-console
    console.log(
      `[formula cost] one row: plain ${accepted[0]} accepted, ${refused[0]} refused; other ${accepted[1]} accepted, ${refused[1]} refused`,
    );
    expect(refused[0], 'plain text, refused by both').to.be.greaterThan(5);
    expect(accepted[0], 'plain text, accepted by both').to.be.greaterThan(15);
    expect(refused[1], 'other text, refused by both').to.be.greaterThan(15);
    expect(accepted[1], 'other text, accepted by both').to.be.greaterThan(5);
  });

  it('reads the same lengths as the grid where a shorter reading would let a document through', async function () {
    this.timeout(120_000);
    const join = (count: number, id: string) => `CONCAT(${list(count, () => `[${id}]`).join(',')})`;
    const sum = (count: number, id: string) => list(count, () => `[${id}]`).join('+');
    const shout = (count: number, text: string) =>
      `LEN(${'UPPER('.repeat(count)}${text}${')'.repeat(count)})`;
    /** `[a]` is 32,000 characters of `letter` in one row; `formula` reads it. */
    const over = (letter: string, formula: string): Props => ({
      columns: [
        { id: 't' },
        { id: 'a', type: 'text', formula: join(16, 't') },
        { id: 'c', formula },
      ],
      data: [{ t: letter.repeat(2000) }],
    });
    const cases: Array<[string, Props, boolean]> = [
      // A number in a column without a type is as long as it is written: 18 characters, so
      // fifty of them joined fifty times over reach the longest text a cell keeps, and a sum
      // that reads it 66 times is more than a row may take. Counted as 8 characters, the same
      // columns would pass.
      [
        'numbers in a text column',
        {
          columns: [
            { id: 'n' },
            { id: 'a', type: 'text', formula: join(50, 'n') },
            { id: 'b', type: 'text', formula: join(50, 'a') },
            { id: 'c', formula: sum(66, 'b') },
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
            { id: 'c', formula: sum(66, 'b') },
          ],
          data: [{ n: 12345678 }],
        },
        false,
      ],
      // Text written in the formula counts with its length: 900 characters thirty-six times
      // over, read 66 times.
      [
        'text written in the formula',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: `CONCAT("${'y'.repeat(900)}", [t])` },
            { id: 'b', type: 'text', formula: join(36, 'a') },
            { id: 'c', formula: sum(66, 'b') },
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
            { id: 'c', formula: sum(66, 'b') },
          ],
          data: [{ t: 'x' }],
        },
        false,
      ],
      // Text written in the formula says what kind the text is, too: one letter beyond U+00FF
      // among 32,000 plain ones, and its case counts four steps a character.
      [
        'a letter written in the formula that is not plain',
        {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: `CONCAT(${list(16, () => '[t]').join(',')}, "ж")` },
            { id: 'c', formula: shout(17, '[a]') },
          ],
          data: [{ t: 'x'.repeat(2000) }],
        },
        true,
      ],
      // A calculated column without a type holds numbers, however long the text its formula
      // joins: reading it costs next to nothing.
      [
        'a calculated column without a type',
        {
          columns: [
            { id: 't' },
            { id: 'a', formula: join(16, 't') },
            { id: 'c', formula: shout(40, '[a]') },
          ],
          data: [{ t: 'ж'.repeat(2000) }],
        },
        false,
      ],
      // A change of case costs four steps a character in text that has characters beyond
      // U+00FF: sixteen of them over 32,000 characters fit in a row (16 * 128,001 + 2 steps),
      // seventeen do not. In plain text it costs one step, and seventeen are a quarter of that.
      ['sixteen changes of case', over('ж', shout(16, '[a]')), false],
      ['seventeen changes of case', over('ж', shout(17, '[a]')), true],
      ['seventeen changes of case of plain text', over('x', shout(17, '[a]')), false],
      ['seventeen changes of case of accented Latin text', over('é', shout(17, '[a]')), false],
      // One row that is not plain makes the column so.
      [
        'seventeen changes of case, one row of two not plain',
        {
          ...over('x', shout(17, '[a]')),
          data: [{ t: 'x'.repeat(2000) }, { t: 'ж' }],
        },
        true,
      ],
      // A comparison puts both sides in small letters: eight of them read 32,000 characters
      // sixteen times at four steps, nine go over. In plain text they cost a quarter.
      ['eight comparisons', over('ж', list(8, () => '([a] = [a])').join('+')), false],
      ['nine comparisons', over('ж', list(9, () => '([a] = [a])').join('+')), true],
      ['nine comparisons of plain text', over('x', list(9, () => '([a] = [a])').join('+')), false],
      // A piece is as long as the count written in the formula, however long its text: 2,000
      // characters seventeen times over are little. A count beyond the text, or one that is
      // computed, leaves the whole text.
      ['a piece of 2,000 characters', over('ж', shout(17, 'LEFT([a], 2000)')), false],
      ['the end of it', over('ж', shout(17, 'RIGHT([a], 2000)')), false],
      ['the middle of it', over('ж', shout(17, 'MID([a], 5, 2000)')), false],
      ['a count with a fraction', over('ж', shout(17, 'LEFT([a], 2000.9)')), false],
      ['a count with an exponent', over('ж', shout(17, 'LEFT([a], 2e3)')), false],
      ['a count with a zero before it', over('ж', shout(17, 'LEFT([a], 02000)')), false],
      ['no count', over('ж', shout(17, 'LEFT([a])')), false],
      ['a count beyond the text', over('ж', shout(17, 'LEFT([a], 40000)')), true],
      ['a count that is computed', over('ж', shout(17, 'LEFT([a], 1000 + 1000)')), true],
      ['a count read from a column', over('ж', shout(17, 'RIGHT([a], LEN([t]))')), true],
      ['the start of MID is not its count', over('ж', shout(17, 'MID([a], 2000, 40000)')), true],
      // The text a piece is cut from is not read, and neither is text that is only measured
      // or passed on: forty lengths of 32,000 characters, forty blanks, forty choices.
      ['lengths', over('ж', list(40, () => 'LEN([a])').join('+')), false],
      ['blanks', over('ж', list(40, () => 'ISBLANK([a])').join(' OR ')), false],
      ['choices', over('ж', list(40, () => 'LEN(COALESCE([a], [t]))').join('+')), false],
      ['branches', over('ж', list(30, () => 'LEN(IF([t] = "", [t], [a]))').join('+')), false],
      // Operators read what they join: a sum of 65 columns of 32,000 characters takes
      // 64,003 + 63 * 32,010 = 2,080,633 steps for a row, and one more part goes over.
      ['a sum of 65 long texts', over('x', sum(65, 'a')), false],
      ['a sum of 66 long texts', over('x', sum(66, 'a')), true],
      // The same as columns of values.
      [
        'seventeen changes of case, rows given as columns',
        {
          ...over('ж', shout(17, '[a]')),
          data: { columns: { t: ['ж'.repeat(2000), 'short'] } },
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
    // until one row is more than the grid computes. Wherever that is, both must say so: in
    // plain text, and in text whose comparisons cost four steps a character.
    const terms = ['[a] = [a]', '-[a] > 1', 'NOT [a] <> "x"', '+[a] <= [a]', '[a] % 2 >= 1'];
    const formulaOf = (count: number) =>
      list(count, (index) => {
        const term = terms[index % terms.length];
        return index === 0 ? term : `${index % 2 === 1 ? 'AND' : 'OR'} ${term}`;
      }).join(' ');
    for (const [letter, from, to] of [
      ['x', 30, 60],
      ['ж', 4, 34],
    ] as const) {
      const answers: boolean[] = [];
      for (let count = from; count <= to; count += 2) {
        const props: Props = {
          columns: [
            { id: 't' },
            { id: 'a', type: 'text', formula: `CONCAT(${list(16, () => '[t]').join(',')})` },
            { id: 'c', formula: formulaOf(count) },
          ],
          data: [{ t: letter.repeat(2000) }],
        };
        const byValidator = refusedByValidator(props);
        expect(byValidator, `${count} terms, "${letter}"`).to.equal(await refusedByGrid(props));
        answers.push(byValidator);
      }
      // The bound is crossed once, somewhere inside the series.
      expect(answers[0], `the shortest, "${letter}"`).to.equal(false);
      expect(answers[answers.length - 1], `the longest, "${letter}"`).to.equal(true);
      expect(answers.join(','), letter).to.equal([...answers].sort().join(','));
    }
  });

  it('accepts no formulas over many rows that the grid refuses to compute', async function () {
    this.timeout(240_000);
    // Many rows, one of them long or all of them; plain text or not; numbers and dates among
    // the text; rows as objects or as columns of values. The budget of a document is a
    // twentieth of what the grid computes, so here the validator refuses far more than the
    // grid would: what it accepts, the grid must compute.
    const random = randomOf(77);
    let accepted = 0;
    let refused = 0;
    for (let round = 0; round < 60; round += 1) {
      const rows = pick(random, [40, 300, 1200, 5000, 5000]);
      const longest = pick(random, [12, 80, 400, 2000, 2000]);
      const number = pick(random, NUMBERS);
      const long = below(random, rows);
      const letter = pick(random, LETTERS);
      const all = random() < 0.4;
      const text = (index: number) =>
        index === long || (all && longest <= 400) ? letter.repeat(longest) : `row ${index}`;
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
    // eslint-disable-next-line no-console
    console.log(`[formula cost] many rows: ${accepted} accepted, ${refused} refused`);
    expect(accepted, 'accepted').to.be.greaterThan(15);
    expect(refused, 'refused').to.be.greaterThan(10);
  });

  /** 5,000 notes, and `count` calculated columns that put them in capitals. */
  const shouting = (
    count: number,
    note: (row: number) => string,
    formula = 'UPPER([note])',
    type: 'text' | null = 'text',
  ): Props => ({
    columns: [
      { id: 'id' },
      { id: 'note' },
      ...list(count, (index) => ({ id: `shout${index}`, ...(type ? { type } : {}), formula })),
    ],
    data: list(5000, (row) => ({ id: `r${row}`, note: note(row) })),
  });
  const firstIssue = (props: Props): string => {
    const result = validateAgentUi(documentOf(props));
    return result.ok ? '' : `${result.issues[0].path}: ${result.issues[0].message}`;
  };
  /** Notes of 400 characters: in plain letters, and in letters beyond U+00FF. */
  const plainNote = (row: number) =>
    `${'A note of some length. '.repeat(18).slice(0, 394)}${100000 + row}`;
  const otherNote = (row: number) =>
    `${'Заметка некоторой длины. '.repeat(18).slice(0, 394)}${100000 + row}`;

  it('accepts ordinary documents, which the grid computes, up to the budget of a document', async function () {
    this.timeout(180_000);
    // UPPER([note]) over 5,000 plain notes of 400 characters is 818 steps a row: one for the
    // column and one for the call, one for a character read and one for a character kept,
    // sixteen for the cell. In every one of the 64 calculated columns a document may have that
    // is 261,760,000 steps of the 500,000,000, and 133,120,000 bytes of text of 134,217,728.
    const plain = shouting(64, plainNote);
    expect(refusedByValidator(plain), 'validator: 64 columns of plain notes').to.equal(false);
    expect(await refusedByGrid(plain), 'grid: 64 columns of plain notes').to.equal(false);
    // In notes with letters beyond U+00FF a change of case counts four steps a character:
    // LEN(UPPER([note])) is 1,611 steps a row, 8,055,000 a column. 62 columns fit, the 63rd
    // goes over. The validator names that column; the grid's own bound is twenty times the
    // budget of a document, and given the same columns it computes them.
    for (const count of [3, 62]) {
      const props = shouting(count, otherNote, 'LEN(UPPER([note]))', null);
      expect(refusedByValidator(props), `validator: ${count} columns`).to.equal(false);
      expect(await refusedByGrid(props), `grid: ${count} columns`).to.equal(false);
    }
    const over = shouting(63, otherNote, 'LEN(UPPER([note]))', null);
    expect(firstIssue(over)).to.match(
      /^\$\.root\.props\.columns\[64\]\.formula: The calculated columns of a document take at most 500,000,000 steps over all its rows .* these take about 507,465,000\. /,
    );
    expect(refusedByValidator(over), 'validator: 63 columns').to.equal(true);
    expect(await refusedByGrid(over), 'grid: 63 columns').to.equal(false);
  });

  it('bounds the text of a document so that the grid holds it whatever the text is', async function () {
    this.timeout(180_000);
    // A text column of notes with letters beyond U+00FF takes two bytes a character and
    // sixteen a cell: 4,080,000 bytes over 5,000 notes of 400 characters. 32 such columns
    // are within the 134,217,728 bytes of a document, the 33rd is not; the grid, whose bound
    // is eight times that, computes them.
    const most = shouting(32, otherNote);
    expect(refusedByValidator(most), 'validator: 32 text columns').to.equal(false);
    expect(await refusedByGrid(most), 'grid: 32 text columns').to.equal(false);
    const over = shouting(33, otherNote);
    expect(firstIssue(over)).to.match(
      /^\$\.root\.props\.columns\[34\]\.formula: The calculated columns of a document hold at most 134,217,728 bytes of text over all its rows /,
    );
    expect(await refusedByGrid(over), 'grid: 33 text columns').to.equal(false);
    // Text can be three times what the estimate takes it for, and the grid counts the text
    // itself. "ΐ" is three characters in capitals: the estimate takes 400 of them for 400
    // characters, and the grid holds 1,200. The most the validator accepts, the grid computes.
    const growing = (copies: number): Props => ({
      columns: [
        { id: 't' },
        { id: 'shout', type: 'text', formula: 'UPPER([t])' },
        ...list(copies, (index) => ({ id: `c${index}`, type: 'text', formula: '[shout]' })),
      ],
      data: list(5000, () => ({ t: 'ΐ'.repeat(400) })),
    });
    expect(refusedByValidator(growing(31)), 'validator: text that grows').to.equal(false);
    expect(await refusedByGrid(growing(31)), 'grid: text that grows').to.equal(false);
    expect(refusedByValidator(growing(32)), 'validator: one more').to.equal(true);
    // A number counts 8 characters where a formula reads it and is written with up to 24:
    // fifty of them joined are 400 characters by the estimate and 1,200 in the grid. Every
    // one of the text columns a document may have fits.
    const written: Props = {
      columns: [
        { id: 'n' },
        { id: 'a', formula: '[n] * 1' },
        { id: 'joined', type: 'text', formula: `CONCAT(${list(50, () => '[a]').join(',')})` },
        ...list(62, (index) => ({ id: `c${index}`, type: 'text', formula: '[joined]' })),
      ],
      data: list(5000, () => ({ n: -1.2345678901234567e-100 })),
    };
    expect(refusedByValidator(written), 'validator: numbers written out').to.equal(false);
    expect(await refusedByGrid(written), 'grid: numbers written out').to.equal(false);
  });

  it('adds up the text the rows hold instead of taking every row for the longest', async function () {
    this.timeout(60000);
    // 5,000 rows of a short note, one of them 2,000 characters long. 33 columns change its
    // case: some 110,000 characters each, not 5,000 times the longest.
    const oneLong = shouting(33, (row) =>
      row === 7 ? 'я'.repeat(2000) : 'заметка такого размера',
    );
    expect(refusedByValidator(oneLong)).to.equal(false);
    expect(await refusedByGrid(oneLong)).to.equal(false);
    // The same columns over 5,000 notes of 400 characters are over the bound of a document:
    // the sum is what counts, and it is the grid's sum.
    const allLong = shouting(33, () => 'я'.repeat(400));
    expect(refusedByValidator(allLong)).to.equal(true);
    expect(firstIssue(allLong)).to.match(/^\$\.root\.props\.columns\[34\]\.formula: /);
    // A cell that is empty counts as nothing and a number as it is written, never as less
    // than the grid counts for a column of numbers.
    const sparse = shouting(33, (row) => (row % 50 === 0 ? 'я'.repeat(2000) : ''));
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
    // (Text with letters beyond U+00FF: two changes of case of 300,000 characters at four
    // steps each are more than a row may take.)
    element.data = [{ note: 'ж'.repeat(300_000) }];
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
    expect((element.getCellElement(0, 'length')?.textContent ?? '').trim()).to.equal('300000');
  });
});
