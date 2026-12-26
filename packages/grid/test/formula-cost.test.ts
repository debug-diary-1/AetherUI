import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFormulaIssue } from '../src/index';
import { ColumnModel } from '../src/internal/columns';
import { judgeFormulas, parseFormula, planFormulas } from '../src/internal/formula';
import { CALC_TEXT_CAP, pipelineCore } from '../src/internal/pipeline-core';
import {
  CUTS,
  defs,
  EIGHT_WHOLE,
  list,
  NESTED_CASE,
  noteOf,
  SIX_SHORT,
  SIXTEEN_NUMBERS,
  tooMuchText,
  TWO_PIECES,
  WHOLE_TEXT,
} from './formula-shapes';
import type { CostColumn } from './formula-shapes';
import { mount } from './helpers';

/**
 * What calculated columns cost, in both directions: formulas that are cheap for each row are
 * computed, and right in every row; formulas whose work or whose text would be too much are
 * refused before anything is computed, with the reason.
 *
 * Whether a column is refused is decided by an estimate that grows with the rows, so the
 * verdicts that matter are the ones at 250,000 and 1,000,000 rows. This file reaches them
 * without the rows, in three ways:
 *
 * - The estimate reads no row: it is arithmetic on the formulas, the number of rows and the
 *   lengths of the text (`judgeFormulas`, which is what the grid itself calls). The verdicts at
 *   the large row counts are asked of it directly, with the numbers it must arrive at.
 * - The engine computes the same formulas over a few thousand rows, and every row is compared
 *   with a reference.
 * - Where a verdict can be reached with fewer rows and longer text (text that all rows share
 *   takes no memory), the grid is given that, and what it shows is compared with what the
 *   estimate said: so the arithmetic asked directly is shown to be the grid's own.
 *
 * Nothing here holds the page to a frame. The same formulas over a million rows, with the
 * rows painted first and no task of 100 ms, and the cases that make a gigabyte of text, are
 * the heavy run (test/heavy, `pnpm test:heavy`), which is for a quiet machine.
 */

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const shown = (grid: AeGrid, row: number, column: string) =>
  grid.getCellElement(row, column)?.textContent ?? null;
const codes = (issues: readonly AeGridFormulaIssue[]) =>
  issues.map((issue) => `${issue.columnId}: ${issue.code}`);

/** The rows of a CSV file, each a list of fields. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at < text.length) {
    let field = '';
    if (text[at] === '"') {
      at++;
      for (;;) {
        const end = text.indexOf('"', at);
        field += text.slice(at, end);
        at = end + 1;
        if (text[at] !== '"') break;
        field += '"';
        at++;
      }
    } else {
      let end = at;
      while (end < text.length && text[end] !== ',' && text[end] !== '\r' && text[end] !== '\n')
        end++;
      field = text.slice(at, end);
      at = end;
    }
    row.push(field);
    if (text[at] === ',') at++;
    else {
      if (text[at] === '\r') at++;
      if (text[at] === '\n') at++;
      rows.push(row);
      row = [];
    }
  }
  return rows;
}

/** What the grid measures of a text column: the longest value, all lengths, and whether all is plain. */
interface Measured {
  longest: number;
  total: number;
  plain: boolean;
}
const measure = (values: readonly string[]): Measured => {
  let longest = 0;
  let total = 0;
  let plain = true;
  const seen = new Map<string, boolean>();
  for (const value of values) {
    longest = Math.max(longest, value.length);
    total += value.length;
    let is = seen.get(value);
    if (is === undefined) {
      is = !/[\u0100-\uffff]/.test(value);
      seen.set(value, is);
    }
    plain &&= is;
  }
  return { longest, total, plain };
};
/** The same for `rows` rows that all hold plain text of `length` characters. */
const each = (length: number, rows: number): Measured => ({
  longest: length,
  total: length * rows,
  plain: true,
});

/**
 * The verdict of the grid's estimate on calculated columns over `rows` rows, read from the
 * columns as the grid reads them: 'ok', or the bound a column is over ('row', 'work', 'text'),
 * or 'reads' for a column that reads one that is refused. `texts` are the text columns of the
 * data, by id.
 */
function judge(
  calculated: ReadonlyArray<{ id: string; type?: string; formula: string }>,
  rows: number,
  texts: Record<string, Measured>,
) {
  const model = new ColumnModel();
  model.setDefs([
    ...Object.keys(texts).map((id) => ({ id })),
    { id: 'n', type: 'number' },
    ...calculated.map(({ id, type, formula }) => ({ id, ...(type ? { type } : {}), formula })),
  ]);
  const { entries, costs, verdicts } = judgeFormulas(
    planFormulas(model.all),
    rows,
    (field) => texts[field],
  );
  expect(
    entries.map((entry) => entry.col.id),
    'every column has a formula the grid reads',
  ).to.deep.equal(calculated.map((column) => column.id));
  return {
    verdicts,
    costs,
    steps: costs.reduce((sum, cost) => sum + cost.steps, 0),
    text: costs.reduce((sum, cost) => sum + cost.text, 0),
    /** The issues the grid lists for these verdicts. */
    issues: entries
      .map((entry, k) =>
        verdicts[k] === 'ok'
          ? ''
          : `${entry.col.id}: ${verdicts[k] === 'reads' ? 'depends-on-error' : 'too-expensive'}`,
      )
      .filter(Boolean),
  };
}
const all = <T>(count: number, verdict: T): T[] => list(count, () => verdict);

/** How long something took, and the longest task the browser reported meanwhile (50 ms and more). */
function tasks() {
  const found: number[] = [];
  const observer = new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) found.push(entry.duration);
  });
  observer.observe({ entryTypes: ['longtask'] });
  return async () => {
    // What the observer has not delivered yet.
    await new Promise((resolve) => setTimeout(resolve, 60));
    observer.disconnect();
    return Math.round(Math.max(0, ...found));
  };
}

/**
 * A refusal is an estimate, so it is there in a moment whatever the work refused would take:
 * 9 to 28 ms were measured for the cases of this file with a second copy of the whole suite
 * running beside it on four cores, and 19 to 47 ms held to two cores with two busy loops on
 * them (30 to 130 ms for a million rows, in the heavy run). The bound is sixty times that.
 * What it tells apart is a refusal from the work itself: the shapes refused here take
 * minutes, or do not end.
 */
const REFUSED_MS = 3000;
/**
 * No task anywhere near a second while a refusal is found. Under the same load the longest
 * task the browser reported was 65 ms, once, on the two busy cores, so the bound is fifteen
 * times what was seen. A page that had started on the refused work would not answer for many
 * seconds.
 */
const TASK_MS = 1000;

describe('what calculated columns cost', () => {
  /** Mount a grid over columnar data and wait until the rows are painted. */
  async function start(
    calculated: readonly object[],
    columns: Record<string, readonly string[] | Float64Array>,
    rows: number,
  ) {
    const grid = await mount({}, { width: 1200, height: 400 });
    const began = performance.now();
    grid.columns = [
      ...Object.keys(columns).map((id) =>
        id === 'n' ? { id, type: 'number', width: 60 } : { id, width: 200 },
      ),
      ...calculated,
    ] as never;
    grid.data = { columns, rowCount: rows } as never;
    await grid.updateComplete;
    await frame();
    return { grid, began };
  }

  /** These columns of every row, as the grid exports them: the header first. */
  async function exported(grid: AeGrid, columns: string[]): Promise<string[][]> {
    return parseCsv(await (await grid.exportCsv({ columns })).text());
  }

  /**
   * Every row of every calculated column, as the grid exports it, against the reference:
   * the rows and columns that differ (the first few).
   */
  async function wrong(
    grid: AeGrid,
    calculated: readonly CostColumn[],
    note: readonly string[],
    n: Float64Array,
  ): Promise<string[]> {
    const file = await exported(
      grid,
      calculated.map((column) => column.id),
    );
    const header = file[0];
    const out: string[] = [];
    if (file.length !== note.length + 1) out.push(`${file.length - 1} rows of ${note.length}`);
    for (const column of calculated) {
      const at = header.indexOf(column.id);
      if (at < 0) out.push(`no column ${column.id}`);
      for (let row = 0; at >= 0 && row < note.length && out.length < 5; row++) {
        const expected = column.expect(note[row], n[row]);
        const got = file[row + 1]?.[at];
        if (got !== expected) out.push(`${column.id}, row ${row}: ${got} instead of ${expected}`);
      }
    }
    return out;
  }

  /**
   * Columns that are computed: the rows are painted before anything else, nothing is refused,
   * and every row of every column holds what the reference says.
   */
  async function computes(calculated: readonly CostColumn[], note: readonly string[]) {
    const rows = note.length;
    const n = Float64Array.from({ length: rows }, (_, i) => i % 90);
    const began = performance.now();
    const { grid } = await start(defs(calculated), { note, n }, rows);
    // The rows first: they are there after one frame, whatever is still to be computed.
    expect(shown(grid, 0, 'n')).to.equal('0');
    expect(shown(grid, 5, 'n')).to.equal('5');
    await grid.whenIdle();
    const idle = performance.now() - began;
    expect(grid.hasAttribute('aria-busy')).to.equal(false);
    // What the estimate says of these rows is what the grid did.
    const said = judge(calculated, rows, { note: measure(note) });
    expect(said.issues).to.deep.equal([]);
    expect(codes(grid.formulaIssues)).to.deep.equal([]);
    // In the cells, and in every row.
    expect(shown(grid, 5, calculated[0].id)).to.equal(calculated[0].expect(note[5], n[5]));
    expect(await wrong(grid, calculated, note, n)).to.deep.equal([]);
    // eslint-disable-next-line no-console
    console.log(
      `[formula cost] ${rows} rows, ${calculated.length} columns (${calculated[0].formula} …): complete after ${Math.round(idle)} ms; ${said.steps} steps, ${said.text} bytes by the estimate`,
    );
    return said;
  }

  /**
   * Columns of which some are refused: the issues are there in a moment, long before the work
   * refused could have been done, they are the ones the estimate names, and the console says
   * which bound.
   */
  async function refuses(
    calculated: ReadonlyArray<{ id: string; type?: string; formula: string }>,
    long: string,
    rows: number,
    expected: readonly string[],
    bound: RegExp,
  ) {
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(String(args[0]));
    };
    try {
      const said = judge(calculated, rows, { long: each(long.length, rows) });
      expect(said.issues, 'by the estimate').to.deep.equal(expected);
      const longest = tasks();
      const n = Float64Array.from({ length: rows }, (_, i) => i % 90);
      const { grid, began } = await start(
        calculated.map((column) => ({ width: 150, ...column })),
        { long: list(rows, () => long), n },
        rows,
      );
      for (let i = 0; i < 600 && grid.formulaIssues.length < expected.length; i++) await frame();
      const refused = performance.now() - began;
      expect(codes(grid.formulaIssues)).to.deep.equal(expected);
      await grid.whenIdle();
      const task = await longest();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${rows} rows, ${calculated.length} columns, ${expected.length} issues: refused after ${Math.round(refused)} ms, longest task ${task} ms`,
      );
      expect(codes(grid.formulaIssues)).to.deep.equal(expected);
      expect(warnings.filter((text) => text.includes('not computed'))[0]).to.match(bound);
      // The rows are there.
      expect(shown(grid, 5, 'n')).to.equal('5');
      expect(refused, 'time to the refusal').to.be.lessThan(REFUSED_MS);
      expect(task, 'longest task').to.be.lessThan(TASK_MS);
      return { grid, n };
    } finally {
      console.warn = warn;
    }
  }

  describe('formulas that are cheap for each row are computed, and right in every row', () => {
    // 60,000 rows are computed in the Worker, 20,000 and fewer on the page.
    let note: string[] = [];
    before(() => {
      note = list(60_000, (i) => noteOf(i, 200));
    });
    after(() => {
      note = [];
    });

    it('takes a short piece of a long note, in small letters, and trims another', async () => {
      await computes(TWO_PIECES, note);
    });

    it('takes the same pieces of notes of 30,000 characters: a piece costs what it holds, not what it was cut from', async () => {
      // The verdict that was wrong at a million rows, reached with 40,000: were a piece counted
      // as long as its text, each of these columns would count 40,000 × 30,016 bytes, more than
      // all calculated columns may hold, and be refused. It holds 20 and 30 characters a row.
      // (Eight different notes, which the rows share: the rows hold 1.2 billion characters and
      // the page a quarter of a million.)
      const notes = list(8, (i) => noteOf(i, 30_000));
      const long = list(40_000, (i) => notes[i % 8]);
      const said = await computes(TWO_PIECES, long);
      expect(said.costs.map((cost) => cost.text)).to.deep.equal([40_000 * 36, 40_000 * 46]);
      expect(said.steps).to.be.lessThan(10_000_000);
    });

    it('computes six short text formulas', async () => {
      await computes(SIX_SHORT, note);
    });

    it('reads all of a long note for numbers, in eight columns', async () => {
      await computes(EIGHT_WHOLE, note.slice(0, 20_000));
    });

    it('computes arithmetic and comparisons in sixteen columns', async () => {
      await computes(SIXTEEN_NUMBERS, note);
    });

    it('cuts a short piece from one text column in 64 columns', async () => {
      await computes(
        CUTS,
        list(10_000, (i) => noteOf(i, 80)),
      );
    });
  });

  describe('the verdict over 250,000 and 1,000,000 rows, by the estimate, which reads no rows', () => {
    it('computes the two pieces of a long note, however long the note is', () => {
      for (const rows of [250_000, 1_000_000]) {
        for (const length of [200, 2_000, 30_000]) {
          const said = judge(TWO_PIECES, rows, { note: each(length, rows) });
          expect(said.verdicts, `${rows} rows of ${length}`).to.deep.equal(['ok', 'ok']);
          // A row of `start` reads its count and the 20 characters it takes, changes their
          // case and keeps them, in a cell of text: 88 steps and 36 bytes, whatever the note.
          // `middle` takes 30 and trims them: 127 and 46.
          expect(said.costs.map((cost) => [cost.steps / rows, cost.text / rows])).to.deep.equal([
            [88, 36],
            [127, 46],
          ]);
        }
      }
    });

    it('computes six short text formulas at every number of rows', () => {
      for (const rows of [250_000, 500_000, 1_000_000]) {
        const said = judge(SIX_SHORT, rows, { note: each(200, rows) });
        expect(said.verdicts, `${rows} rows`).to.deep.equal(all(6, 'ok'));
        // 1,113 steps and 206 bytes a row for the six: a tenth of the work the grid may do and
        // a fifth of the text it may hold, at a million rows.
        expect(said.costs.map((cost) => [cost.steps / rows, cost.text / rows])).to.deep.equal([
          [88, 36],
          [127, 46],
          [64, 28],
          [82, 37],
          [267, 21],
          [134, 40],
        ]);
      }
    });

    it('computes eight columns that read all of a note, and sixteen of arithmetic', () => {
      for (const rows of [250_000, 1_000_000]) {
        const whole = judge(EIGHT_WHOLE, rows, { note: each(200, rows) });
        expect(whole.verdicts, `${rows} rows`).to.deep.equal(all(8, 'ok'));
        // A column trims 200 characters and changes the case of 200, and keeps a number.
        expect(whole.costs.map((cost) => [cost.steps / rows, cost.text])).to.deep.equal(
          all(8, [449, 0]),
        );
        const numbers = judge(SIXTEEN_NUMBERS, rows, {});
        expect(numbers.verdicts, `${rows} rows`).to.deep.equal(all(16, 'ok'));
        expect(numbers.costs.map((cost) => [cost.steps / rows, cost.text])).to.deep.equal(
          all(16, [110, 0]),
        );
      }
    });

    it('computes 64 columns that cut a short piece from one text column, until the pieces are a gigabyte', () => {
      // 24 bytes a cell: 8 characters and the cell. 59 of the 64 were refused at 300,000 rows
      // when a piece counted as long as its text.
      for (const rows of [250_000, 300_000]) {
        const said = judge(CUTS, rows, { note: each(80, rows) });
        expect(said.verdicts, `${rows} rows`).to.deep.equal(all(64, 'ok'));
        expect(said.text).to.equal(64 * 24 * rows);
      }
      // At a million rows 44 columns are 1,056,000,000 bytes, and the 45th would pass
      // 1,073,741,824.
      const million = judge(CUTS, 1_000_000, { note: each(80, 1_000_000) });
      expect(million.verdicts).to.deep.equal([...all(44, 'ok'), ...all(20, 'text')]);
    });

    it('computes four text columns just under a gigabyte, and refuses a fifth', () => {
      // A column of 239 characters a row takes 255 bytes a row: four take 1,020,000,000 of the
      // 1,073,741,824 bytes at a million rows.
      const said = judge(WHOLE_TEXT, 1_000_000, { note: each(239, 1_000_000) });
      expect(said.verdicts).to.deep.equal(['ok', 'ok', 'ok', 'ok', 'text']);
      expect(said.costs.map((cost) => cost.text)).to.deep.equal(all(5, 255_000_000));
      expect(judge(WHOLE_TEXT, 250_000, { note: each(239, 250_000) }).verdicts).to.deep.equal(
        all(5, 'ok'),
      );
    });

    it('refuses nested changes of case over long text, and text that would fill the memory', () => {
      for (const rows of [250_000, 1_000_000]) {
        const nested = judge(
          list(64, (i) => ({ id: `c${i}`, formula: NESTED_CASE })),
          rows,
          { long: each(1000, rows) },
        );
        expect(nested.verdicts, `${rows} rows`).to.deep.equal(all(64, 'work'));
        // So many thousand characters a row that a column is half over the bound.
        const parts = Math.ceil((1.5 * 2 ** 30) / rows / 1000);
        const text = judge(tooMuchText(parts, 1000), rows, { long: each(1000, rows) });
        expect(text.verdicts, `${rows} rows`).to.deep.equal([
          'text',
          'text',
          'text',
          'text',
          'reads',
          'ok',
        ]);
      }
    });
  });

  describe('formulas whose work or text would be too much are refused before computing', () => {
    it('refuses 64 columns of nested changes of case over long text', async () => {
      // 132 changes of case of 10,000 characters a row are 1.3 million steps a row, within
      // what one row may take, and over 60,000 rows 79 billion: each column alone is more
      // than the grid computes for all of them. (At a million rows the same columns pass the
      // bound with 1,000 characters a row.) From 50,000 rows on the grid measures the text a
      // stretch of rows at a time, as it does for a million: measured short, by its first
      // stretch alone, the first column would be within the bound.
      const long = 'lorem ipsum '.repeat(834).slice(0, 10_000);
      const { grid } = await refuses(
        list(64, (i) => ({ id: `c${i}`, formula: NESTED_CASE })),
        long,
        60_000,
        list(64, (i) => `c${i}: too-expensive`),
        /would take more than 10000000000 steps of work/,
      );
      expect(shown(grid, 0, 'c0')).to.equal('#ERROR');
    });

    it('refuses text columns that would fill the memory, however the text is made', async () => {
      // A cell holds 32,767 characters at the most, so 40,000 rows of that are 1.3 billion
      // bytes for each of the four columns. The work to make them is within the budget.
      const long = 'lorem ipsum '.repeat(667).slice(0, 8000);
      const rows = 40_000;
      const { grid } = await refuses(
        tooMuchText(5, 8000),
        long,
        rows,
        [
          'joined: too-expensive',
          'whole: too-expensive',
          'pieces: too-expensive',
          'counted: too-expensive',
          'length: depends-on-error',
        ],
        /would take more than 1073741824 bytes of memory/,
      );
      expect(shown(grid, 0, 'joined')).to.equal('#ERROR');
      expect(shown(grid, 0, 'length')).to.equal('#REF!');
      // What costs little is computed beside them, in every row.
      const file = await exported(grid, ['short']);
      expect(file.length).to.equal(rows + 1);
      expect(file.filter((line, row) => row > 0 && line[0] !== 'lorem').length).to.equal(0);
    });

    it('holds all text columns together against the bound: four are computed and the fifth is refused', async () => {
      // A piece with a computed count can be the whole text, so each column counts 20,000 ×
      // 13,016 bytes: four are 1,041,280,000 of the 1,073,741,824 and the fifth goes over.
      // What they really hold is 0 to 89 characters a row.
      const long = 'lorem ipsum '.repeat(1084).slice(0, 13_000);
      const rows = 20_000;
      const columns = list(5, (i) => ({
        id: `c${i}`,
        type: 'text' as const,
        formula: `RIGHT([long], [n] + ${i})`,
      }));
      const { grid, n } = await refuses(
        columns,
        long,
        rows,
        ['c4: too-expensive'],
        /"c4" not computed: .* would take more than 1073741824 bytes of memory/,
      );
      const file = await exported(
        grid,
        columns.map((column) => column.id),
      );
      const bad: string[] = [];
      for (let i = 0; i < 5; i++) {
        const at = file[0].indexOf(`c${i}`);
        for (let row = 0; row < rows && bad.length < 5; row++) {
          const count = n[row] + i;
          const expected = i === 4 ? '#ERROR' : count === 0 ? '' : long.slice(-count);
          if (file[row + 1][at] !== expected) bad.push(`c${i}, row ${row}: ${file[row + 1][at]}`);
        }
      }
      expect(bad).to.deep.equal([]);
    });

    it('counts the text a column really makes in bytes, and stops at what is left of the bound', () => {
      // The estimate takes text in capitals for as long as it was, and "ΐ" is three characters
      // in capitals: the engine counts what it makes (two bytes a character beyond U+00FF, one
      // otherwise, 16 a cell) and stops a column when that passes what it was given. Over a
      // gigabyte this is in the heavy run; here the engine is given three rows and a small cap.
      const core = pipelineCore();
      const wide = 'ΐ'.repeat(100);
      const plain = 'a'.repeat(100);
      core.setColumn('wide', { kind: 's', type: 'text', data: [wide, wide, wide] });
      core.setColumn('plain', { kind: 's', type: 'text', data: [plain, plain, plain] });
      const calc = (column: string, cap?: number) => {
        const parsed = parseFormula(`UPPER([${column}])`);
        if (!parsed.ok) throw new Error(parsed.code);
        return core.calc({ ast: parsed.ast, deps: [column], type: 'text', rowCount: 3, cap });
      };
      // 300 characters a row, at two bytes: 3 × (600 + 16).
      expect(calc('wide').size).to.equal(1848);
      expect((calc('wide').data as string[])[2]).to.equal(wide.toUpperCase());
      expect(wide.toUpperCase().length).to.equal(300);
      // 100 characters a row, at one byte: 3 × (100 + 16).
      expect(calc('plain').size).to.equal(348);
      // 948 characters with their cells are under a cap of 1,000, and 1,848 bytes are not.
      expect(() => calc('wide', 1000)).to.throw(CALC_TEXT_CAP);
      expect(calc('wide', 1848).size).to.equal(1848);
      expect(calc('plain', 1000).size).to.equal(348);
    });
  });
});
