import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFormulaIssue } from '../src/index';
import { mount } from './helpers';

/**
 * Calculated columns over many rows, in both directions: formulas that are cheap for each row
 * are computed however many rows there are, with the rows painted first and the page never
 * kept busy; formulas whose work or whose text would be too much are refused before anything is
 * computed. The same cases run at 250,000 and at 1,000,000 rows (formula-cost-250000.test.ts,
 * formula-cost-1000000.test.ts): what is refused is decided by an estimate that grows with the
 * rows, and a cheap formula must not be refused for their number alone.
 */

const list = <T>(n: number, item: (i: number) => T) => Array.from({ length: n }, (_, i) => item(i));
const nest = (name: string, depth: number, inner: string) =>
  `${`${name}(`.repeat(depth)}${inner}${')'.repeat(depth)}`;
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const shown = (grid: AeGrid, row: number, column: string) =>
  grid.getCellElement(row, column)?.textContent ?? null;
const codes = (issues: readonly AeGridFormulaIssue[]) =>
  issues.map((issue) => `${issue.columnId}: ${issue.code}`);

/** Wait, a frame at a time, until a cell has its text. */
async function filled(grid: AeGrid, row: number, column: string): Promise<void> {
  for (let i = 0; i < 600 && !grid.getCellElement(row, column)?.textContent; i++) await frame();
}

/**
 * How long the page was kept busy while something ran: the longest task the browser reports
 * (50 ms and more) and the longest wait of a 5 ms timer and of a frame.
 */
function watch() {
  const tasks: number[] = [];
  const observer = new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) tasks.push(entry.duration);
  });
  observer.observe({ entryTypes: ['longtask'] });
  let timer = 0;
  let last = performance.now();
  const interval = setInterval(() => {
    const now = performance.now();
    timer = Math.max(timer, now - last);
    last = now;
  }, 5);
  let frames = 0;
  let lastFrame = performance.now();
  let on = true;
  const tick = () => {
    const now = performance.now();
    frames = Math.max(frames, now - lastFrame);
    lastFrame = now;
    if (on) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return {
    async stop() {
      // What the observer has not delivered yet.
      await new Promise((resolve) => setTimeout(resolve, 60));
      on = false;
      clearInterval(interval);
      observer.disconnect();
      return {
        task: Math.round(Math.max(0, ...tasks)),
        timer: Math.round(timer),
        frame: Math.round(frames),
      };
    },
  };
}

/** The budget is 50 ms; a run on a busy machine is allowed twice that, as in responsiveness.test.ts. */
const BLOCK_MS = 100;
/**
 * Where the results are hundreds of megabytes of text in tens of millions of cells, the engine
 * collects memory while they arrive: one pause of 50 to 130 ms was measured in some runs, which
 * no slicing of the grid's own work removes. Such cases are held to this.
 */
const COLLECT_MS = 250;
/** A refusal is an estimate: it is there in a moment, whatever the work refused would take. */
const REFUSED_MS = 2000;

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
const trimmed = (text: string) => text.trim().replace(/ {2,}/g, ' ');

interface Calculated {
  id: string;
  type?: 'text';
  formula: string;
}

/** The suite, for `rows` rows. */
export function formulaCostAt(rows: number): void {
  const label = rows.toLocaleString('en-US');
  describe(`calculated columns over ${label} rows`, () => {
    // Built once: a note of 200 characters a row, a text of 1,000 characters that every row
    // shares, and a number.
    let note: string[] = [];
    let long: string[] = [];
    let n = new Float64Array(0);
    before(function () {
      this.timeout(120000);
      const shared = 'lorem ipsum '.repeat(84).slice(0, 1000);
      note = list(rows, (i) => noteOf(i, 200));
      long = list(rows, () => shared);
      n = Float64Array.from({ length: rows }, (_, i) => i % 90);
    });
    after(() => {
      note = [];
      long = [];
      n = new Float64Array(0);
    });

    const base = [
      { id: 'note', width: 200 },
      { id: 'long', width: 80 },
      { id: 'n', type: 'number' as const, width: 60 },
    ];
    /** Assign the rows and the columns, and wait until the rows are painted. */
    async function start(calculated: readonly Calculated[], width = 1200) {
      const grid = await mount({}, { width, height: 400 });
      const began = performance.now();
      grid.columns = [...base, ...calculated.map((column) => ({ width: 150, ...column }))] as never;
      grid.data = { columns: { note, long, n }, rowCount: rows } as never;
      await grid.updateComplete;
      await frame();
      return { grid, began };
    }

    /**
     * Columns that are computed: the rows are painted while the grid is still working, the
     * calculated cells in view follow, nothing is refused and the page is never kept busy for
     * longer than `block`.
     */
    async function computes(
      calculated: readonly Calculated[],
      expected: Record<string, (row: number) => string>,
      block = BLOCK_MS,
    ): Promise<AeGrid> {
      const { grid, began } = await start(calculated);
      // The rows first: they are there while the columns are being computed.
      expect(shown(grid, 0, 'note')).to.equal(note[0]);
      expect(shown(grid, 5, 'note')).to.equal(note[5]);
      expect(grid.getAttribute('aria-busy')).to.equal('true');
      const busy = watch();
      const first = Object.keys(expected)[0];
      await filled(grid, 0, first);
      const cell = performance.now() - began;
      await grid.whenIdle();
      const idle = performance.now() - began;
      const blocked = await busy.stop();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${label} rows, ${calculated.length} columns (${calculated[0].formula} …): first calculated cell after ${Math.round(cell)} ms, complete after ${Math.round(idle)} ms, longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms`,
      );
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
      expect(codes(grid.formulaIssues)).to.deep.equal([]);
      for (const [id, value] of Object.entries(expected)) {
        for (const row of [0, 5])
          expect(shown(grid, row, id), `${id}, row ${row}`).to.equal(value(row));
      }
      expect(blocked.task, 'longest task').to.be.lessThan(block);
      expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(block);
      return grid;
    }

    /**
     * Columns that are refused: the issues are there in a moment, long before the work refused
     * could have been done, and the page was not kept busy.
     */
    async function refuses(
      calculated: readonly Calculated[],
      expected: readonly string[],
      bound: RegExp,
    ) {
      // The console says which bound a column is over.
      const warnings: string[] = [];
      const warn = console.warn;
      console.warn = (...args: unknown[]) => {
        warnings.push(String(args[0]));
      };
      try {
        return await refused(calculated, expected, bound, warnings);
      } finally {
        console.warn = warn;
      }
    }
    async function refused(
      calculated: readonly Calculated[],
      expected: readonly string[],
      bound: RegExp,
      warnings: readonly string[],
    ) {
      const { grid, began } = await start(calculated);
      const busy = watch();
      for (let i = 0; i < 600 && grid.formulaIssues.length < expected.length; i++) await frame();
      const refused = performance.now() - began;
      expect(codes(grid.formulaIssues)).to.deep.equal(expected);
      expect(refused, 'time to the refusal').to.be.lessThan(REFUSED_MS);
      await grid.whenIdle();
      const blocked = await busy.stop();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${label} rows, ${calculated.length} columns (${calculated[0].formula.slice(0, 40)} …): refused after ${Math.round(refused)} ms, longest task ${blocked.task} ms, timer gap ${blocked.timer} ms`,
      );
      expect(codes(grid.formulaIssues)).to.deep.equal(expected);
      expect(warnings.filter((text) => text.includes('not computed'))[0]).to.match(bound);
      expect(shown(grid, 0, 'note')).to.equal(note[0]);
      expect(blocked.task, 'longest task').to.be.lessThan(BLOCK_MS);
      expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(BLOCK_MS);
      return grid;
    }

    describe('formulas that are cheap for each row are computed', () => {
      it('takes a short piece of a long note, in small letters, and trims another', async function () {
        this.timeout(120000);
        // The two columns that were refused at a million rows when a piece counted as long as
        // the text it was cut from.
        await computes(
          [
            { id: 'start', type: 'text', formula: 'LOWER(LEFT([note], 20))' },
            { id: 'middle', type: 'text', formula: 'TRIM(MID([note], 3, 30))' },
          ],
          {
            start: (row) => note[row].slice(0, 20).toLowerCase(),
            middle: (row) => trimmed(note[row].slice(2, 32)),
          },
        );
      });

      it('computes six short text formulas', async function () {
        this.timeout(120000);
        await computes(
          [
            { id: 'a', type: 'text', formula: 'LOWER(LEFT([note], 20))' },
            { id: 'b', type: 'text', formula: 'TRIM(MID([note], 3, 30))' },
            { id: 'c', type: 'text', formula: 'UPPER(RIGHT([note], 12))' },
            { id: 'd', type: 'text', formula: 'CONCAT(LEFT([note], 10), " / ", [n])' },
            { id: 'e', type: 'text', formula: 'IF([n] > 45, "high", LEFT(TRIM([note]), 5))' },
            { id: 'f', type: 'text', formula: 'TRIM(LOWER(MID([note], 40, 24)))' },
          ],
          {
            a: (row) => note[row].slice(0, 20).toLowerCase(),
            b: (row) => trimmed(note[row].slice(2, 32)),
            c: (row) => note[row].slice(-12).toUpperCase(),
            d: (row) => `${note[row].slice(0, 10)} / ${n[row]}`,
            e: (row) => (n[row] > 45 ? 'high' : trimmed(note[row]).slice(0, 5)),
            f: (row) => trimmed(note[row].slice(39, 63).toLowerCase()),
          },
        );
      });

      it('reads all of a long note for numbers, in eight columns', async function () {
        this.timeout(120000);
        await computes(
          list(8, (i) => ({
            id: `c${i}`,
            formula: `LEN(TRIM([note])) + LEN(LOWER([note])) + ${i}`,
          })),
          {
            c0: (row) => String(trimmed(note[row]).length + 200),
            c7: (row) => String(trimmed(note[row]).length + 207),
          },
        );
      });

      it('computes arithmetic and comparisons in sixteen columns', async function () {
        this.timeout(120000);
        await computes(
          list(16, (i) => ({
            id: `c${i}`,
            formula: `IF([n] * ${i + 1} >= 90, ROUND([n] / ${i + 2}, 2), [n] + ${i})`,
          })),
          {
            c0: (row) => String(n[row] >= 90 ? n[row] / 2 : n[row]),
            c1: (row) =>
              String(n[row] * 2 >= 90 ? Math.round((n[row] / 3) * 100) / 100 : n[row] + 1),
          },
        );
      });
    });

    describe('formulas whose work or text would be too much are refused before computing', () => {
      it('refuses 64 columns of nested changes of case over long text', async function () {
        this.timeout(120000);
        // Each takes 3 × 44 changes of case of 1,000 characters a row: more than the grid
        // computes for all its calculated columns together, from 76,000 rows on.
        const formula = list(
          3,
          () => `LEN(${nest('UPPER', 22, nest('LOWER', 22, '[long]'))})`,
        ).join('+');
        const grid = await refuses(
          list(64, (i) => ({ id: `c${i}`, formula })),
          list(64, (i) => `c${i}: too-expensive`),
          /would take more than 10000000000 steps of work/,
        );
        expect(shown(grid, 0, 'c0')).to.equal('#ERROR');
      });

      it('refuses text columns that would fill the memory, however the text is made', async function () {
        this.timeout(120000);
        const join = (count: number, part: string) =>
          `CONCAT(${list(count, () => part).join(',')})`;
        // So many thousand characters a row that a column is half over the bound: 7,000 at
        // 250,000 rows and 2,000 at 1,000,000. The work to make them is within the budget.
        const parts = Math.ceil((1.5 * 2 ** 30) / rows / 1000);
        const grid = await refuses(
          [
            { id: 'joined', type: 'text', formula: join(parts, '[long]') },
            // A count far beyond the text cuts nothing off.
            { id: 'whole', type: 'text', formula: `LEFT(${join(parts, '[long]')}, 1000000)` },
            // Short pieces, joined again.
            { id: 'pieces', type: 'text', formula: join(parts * 2, 'LEFT([long], 500)') },
            // A count that is computed can be anything: the piece counts as the whole text.
            { id: 'counted', type: 'text', formula: `RIGHT(${join(parts, '[long]')}, [n])` },
            { id: 'length', formula: 'LEN([joined])' },
            // What costs little is computed beside them.
            { id: 'short', type: 'text', formula: 'LEFT([long], 5)' },
          ],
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
        expect(shown(grid, 0, 'short')).to.equal('lorem');
      });
    });
  });
}

/**
 * The cases whose results are hundreds of megabytes: 64 columns that each cut a short piece
 * from one text column, a set of text columns just under the bound of the grid, and a column
 * whose text is longer than estimated.
 */
export function formulaCostHeavy(): void {
  describe('calculated text of hundreds of megabytes', () => {
    for (const rows of [250_000, 300_000]) {
      it(`computes 64 columns that each cut a short piece from one text column, over ${rows.toLocaleString('en-US')} rows`, async function () {
        this.timeout(180000);
        // Refused in 59 of 64 columns at 300,000 rows when a piece counted as long as its text.
        const note = list(rows, (i) => noteOf(i, 80));
        const grid = await mount({}, { width: 1200, height: 400 });
        grid.columns = [
          { id: 'note', width: 200 },
          ...list(64, (i) => ({
            id: `c${i}`,
            type: 'text' as const,
            formula: `MID([note], ${i + 1}, 8)`,
            width: 90,
          })),
        ] as never;
        grid.data = { columns: { note }, rowCount: rows } as never;
        await grid.updateComplete;
        await frame();
        expect(shown(grid, 0, 'note')).to.equal(note[0]);
        expect(grid.getAttribute('aria-busy')).to.equal('true');
        const busy = watch();
        await grid.whenIdle();
        const blocked = await busy.stop();
        // eslint-disable-next-line no-console
        console.log(
          `[formula cost] ${rows} rows, 64 cuts: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms`,
        );
        expect(codes(grid.formulaIssues)).to.deep.equal([]);
        for (const k of [0, 1, 7]) {
          for (const row of [0, 5]) {
            expect(shown(grid, row, `c${k}`), `c${k}, row ${row}`).to.equal(
              note[row].slice(k, k + 8),
            );
          }
        }
        expect(blocked.task, 'longest task').to.be.lessThan(COLLECT_MS);
        expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(COLLECT_MS);
      });
    }

    it('computes four text columns just under the bound of a gigabyte, and refuses a fifth', async function () {
      this.timeout(180000);
      const rows = 1_000_000;
      // A column of 239 characters a row takes 255 bytes a row: four take 1,020,000,000 of the
      // 1,073,741,824 bytes the text of calculated columns may take, and a fifth goes over.
      const note = list(rows, (i) => noteOf(i, 239));
      const formulas = [
        'UPPER([note])',
        'LOWER([note])',
        'TRIM([note])',
        'UPPER(LOWER([note]))',
        'LOWER(UPPER([note]))',
      ];
      const grid = await mount({}, { width: 1200, height: 400 });
      grid.columns = [
        { id: 'note', width: 200 },
        ...formulas.map((formula, i) => ({
          id: `c${i}`,
          type: 'text' as const,
          formula,
          width: 150,
        })),
      ] as never;
      grid.data = { columns: { note }, rowCount: rows } as never;
      await grid.updateComplete;
      await frame();
      expect(shown(grid, 0, 'note')).to.equal(note[0]);
      const busy = watch();
      await grid.whenIdle();
      const blocked = await busy.stop();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${rows} rows, text at the bound: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms`,
      );
      expect(codes(grid.formulaIssues)).to.deep.equal(['c4: too-expensive']);
      expect(shown(grid, 0, 'c0')).to.equal(note[0].toUpperCase());
      expect(shown(grid, 5, 'c1')).to.equal(note[5].toLowerCase());
      expect(shown(grid, 5, 'c2')).to.equal(trimmed(note[5]));
      expect(shown(grid, 0, 'c3')).to.equal(note[0].toUpperCase());
      expect(shown(grid, 0, 'c4')).to.equal('#ERROR');
      expect(blocked.task, 'longest task').to.be.lessThan(COLLECT_MS);
      expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(COLLECT_MS);
    });

    it('stops a column whose text turns out three times its estimate, at the bound', async function () {
      this.timeout(180000);
      const rows = 18_500;
      // "ΐ" is three characters in capitals, and the estimate takes text in capitals for as
      // long as it was: 10,000 of them a row are 370,296,000 bytes by the estimate (two a
      // character and 16 a cell), so the column is accepted. The text itself is 30,000
      // characters a row, 1,110,296,000 bytes: the grid counts it while it computes and stops
      // the column at the bound. (Counted in characters, 555 million, it would not.)
      const text = 'ΐ'.repeat(10_000);
      const grid = await mount({}, { width: 800, height: 400 });
      const warnings: string[] = [];
      const warn = console.warn;
      console.warn = (...args: unknown[]) => {
        warnings.push(String(args[0]));
      };
      try {
        grid.columns = [
          { id: 'id', type: 'number', width: 80 },
          { id: 't', width: 120 },
          { id: 'shout', type: 'text', formula: 'UPPER([t])', width: 200 },
          { id: 'length', formula: 'LEN([t])', width: 100 },
        ] as never;
        grid.data = list(rows, (i) => ({ id: i, t: text })) as never;
        await grid.updateComplete;
        await frame();
        expect(shown(grid, 0, 'id')).to.equal('0');
        // Accepted by the estimate: nothing is refused before the text is there.
        expect(codes(grid.formulaIssues)).to.deep.equal([]);
        const busy = watch();
        await grid.whenIdle();
        const blocked = await busy.stop();
        // eslint-disable-next-line no-console
        console.log(
          `[formula cost] ${rows} rows, text three times its estimate: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms`,
        );
        expect(codes(grid.formulaIssues)).to.deep.equal(['shout: too-expensive']);
        expect(shown(grid, 0, 'shout')).to.equal('#ERROR');
        expect(shown(grid, 0, 'length')).to.equal('10000');
        expect(warnings.filter((line) => line.includes('not computed'))[0]).to.match(
          /"shout" not computed: .* would take more than 1073741824 bytes of memory/,
        );
        expect(blocked.task, 'longest task').to.be.lessThan(COLLECT_MS);
        expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(COLLECT_MS);
      } finally {
        console.warn = warn;
      }
    });
  });
}
