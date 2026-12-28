import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFormulaIssue } from '../../src/index';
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
  trimmed,
  TWO_PIECES,
  WHOLE_TEXT,
} from '../formula-shapes';
import type { CostColumn } from '../formula-shapes';
import { mount } from '../helpers';
import { heap } from '../input';

/**
 * The heavy run (`pnpm --filter @aetherui-kit/grid test:heavy`; not part of `pnpm test`, see
 * INTERNALS.md, "The heavy run"). Calculated columns over 250,000 and 1,000,000 rows, in both
 * directions: formulas that are cheap for each row are computed however many rows there are,
 * with the rows painted first and the page never kept busy; formulas whose work or whose text
 * would be too much are refused before anything is computed. The same cases run at both row
 * counts (formula-cost-250000.test.ts, formula-cost-1000000.test.ts): what is refused is
 * decided by an estimate that grows with the rows, and a cheap formula must not be refused for
 * their number alone.
 *
 * These tests hold the page to frames, so they are for a quiet machine: a bound of 100 ms for
 * the longest task or the longest wait of a timer fails on a machine that is doing something
 * else, and the last file makes more than a gigabyte of text. The verdicts themselves (what is
 * computed, with what values, and what is refused, for which reason) are tested without timing
 * and without the memory in test/formula-cost.test.ts, which every run includes.
 */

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
 * (50 ms and more) and the longest wait of a 5 ms timer and of a frame. A pause of the engine
 * (a collection of memory) is no task and is not reported as one: it shows only as a timer that
 * arrives late, and some arrive after the work is done, when what the work left behind is
 * collected. So `stop()` goes on watching for `SETTLE_MS` after it is called, and `late` lists
 * every wait of the timer of 50 ms and more with the time it ended at, counted from the start
 * (`+` marks the ones after `stop()` was called).
 */
const SETTLE_MS = 1500;
function watch() {
  const tasks: number[] = [];
  const observer = new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) tasks.push(entry.duration);
  });
  observer.observe({ entryTypes: ['longtask'] });
  const began = performance.now();
  let stopped = 0;
  const late: string[] = [];
  let timer = 0;
  let last = began;
  const interval = setInterval(() => {
    const now = performance.now();
    const gap = now - last;
    timer = Math.max(timer, gap);
    if (gap >= 50) late.push(`${Math.round(gap)}@${stopped ? '+' : ''}${Math.round(now - began)}`);
    last = now;
  }, 5);
  let frames = 0;
  let lastFrame = began;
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
      stopped = performance.now();
      // What is collected after the work, and what the observer has not delivered yet.
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      on = false;
      clearInterval(interval);
      observer.disconnect();
      return {
        task: Math.round(Math.max(0, ...tasks)),
        timer: Math.round(timer),
        frame: Math.round(frames),
        late: late.length
          ? ` (late timers: ${late.join(', ')}; watched ${Math.round(stopped - began)} ms)`
          : '',
      };
    },
  };
}

/** The budget is 50 ms; a run on a busy machine is allowed twice that, as in responsiveness.test.ts. */
const BLOCK_MS = 100;
/**
 * The same bound where the results are hundreds of megabytes of text in tens of millions of
 * cells. (It was 250 ms while that text was a string a cell on the page, which the engine
 * collected with pauses of 50 to 230 ms; the text now stays in the buffers the Worker hands
 * over.)
 */
const TEXT_MS = BLOCK_MS;
/**
 * The one case that stays at the bound it had: a million rows of data, which are a million
 * strings of the test on the page, and a gigabyte of results beside them. The engine collects
 * its memory as the buffers of the results arrive, and what a collection costs is the strings
 * of the data it has to visit: 22 to 29 ms on a machine doing nothing else, and one pause of
 * 50 to 140 ms in about half the runs beside two other jobs, before and after the results
 * moved into buffers. Too close to 100 ms to be held to it.
 */
const DATA_MS = 250;
/** A refusal is an estimate: it is there in a moment, whatever the work refused would take. */
const REFUSED_MS = 2000;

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
    // What the test before left behind is collected before the next one is watched: collected
    // during it, it is a pause that is not the grid's.
    beforeEach(async function () {
      this.timeout(60000);
      await heap();
    });

    const base = [
      { id: 'note', width: 200 },
      { id: 'long', width: 80 },
      { id: 'n', type: 'number' as const, width: 60 },
    ];
    /** Assign the rows and the columns, and wait until the rows are painted. */
    async function start(calculated: readonly object[], width = 1200) {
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
    async function computes(calculated: readonly CostColumn[], block = BLOCK_MS): Promise<AeGrid> {
      const { grid, began } = await start(defs(calculated));
      // The rows first: they are there while the columns are being computed.
      expect(shown(grid, 0, 'note')).to.equal(note[0]);
      expect(shown(grid, 5, 'note')).to.equal(note[5]);
      expect(grid.getAttribute('aria-busy')).to.equal('true');
      const busy = watch();
      await filled(grid, 0, calculated[0].id);
      const cell = performance.now() - began;
      await grid.whenIdle();
      const idle = performance.now() - began;
      const blocked = await busy.stop();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${label} rows, ${calculated.length} columns (${calculated[0].formula} …): first calculated cell after ${Math.round(cell)} ms, complete after ${Math.round(idle)} ms, longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms${blocked.late}`,
      );
      expect(grid.hasAttribute('aria-busy')).to.equal(false);
      expect(codes(grid.formulaIssues)).to.deep.equal([]);
      for (const column of calculated.slice(0, 8)) {
        for (const row of [0, 5]) {
          expect(shown(grid, row, column.id), `${column.id}, row ${row}`).to.equal(
            column.expect(note[row], n[row]),
          );
        }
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
      calculated: readonly object[],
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
      calculated: readonly object[],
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
        `[formula cost] ${label} rows, ${calculated.length} columns, ${expected.length} issues: refused after ${Math.round(refused)} ms, longest task ${blocked.task} ms, timer gap ${blocked.timer} ms`,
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
        await computes(TWO_PIECES);
      });

      it('computes six short text formulas', async function () {
        this.timeout(120000);
        await computes(SIX_SHORT);
      });

      it('reads all of a long note for numbers, in eight columns', async function () {
        this.timeout(120000);
        await computes(EIGHT_WHOLE);
      });

      it('computes arithmetic and comparisons in sixteen columns', async function () {
        this.timeout(120000);
        await computes(SIXTEEN_NUMBERS);
      });
    });

    describe('formulas whose work or text would be too much are refused before computing', () => {
      it('refuses 64 columns of nested changes of case over long text', async function () {
        this.timeout(120000);
        const grid = await refuses(
          list(64, (i) => ({ id: `c${i}`, formula: NESTED_CASE })),
          list(64, (i) => `c${i}: too-expensive`),
          /would take more than 10000000000 steps of work/,
        );
        expect(shown(grid, 0, 'c0')).to.equal('#ERROR');
      });

      it('refuses text columns that would fill the memory, however the text is made', async function () {
        this.timeout(120000);
        // So many thousand characters a row that a column is half over the bound: 7,000 at
        // 250,000 rows and 2,000 at 1,000,000. The work to make them is within the budget.
        const parts = Math.ceil((1.5 * 2 ** 30) / rows / 1000);
        const grid = await refuses(
          tooMuchText(parts, 1000),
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
    // What the test before left behind (a gigabyte of text, in one of them) is collected before
    // the next one is watched: collected during it, it is a pause that is not the grid's.
    beforeEach(async function () {
      this.timeout(60000);
      await heap();
    });

    it('computes 60 columns that each cut a piece from text that is not Latin, over 400,000 rows', async function () {
      this.timeout(180000);
      const rows = 400_000;
      const words = ['альфа', 'браво', 'чарли', 'дельта', 'эхо', 'фокстрот', 'гольф', 'отель'];
      const note = list(rows, (i) => {
        let text = `Заказ ${i}: `;
        for (let k = i; text.length < 80; k++)
          text += `${words[k % 8]} ${words[(k * 7 + 3) % 8]}, `;
        return text.slice(0, 80);
      });
      const cuts = list(60, (k) => ({
        id: `c${k}`,
        type: 'text' as const,
        formula: `MID([note], ${k + 1}, 8)`,
        width: 90,
      }));
      const grid = await mount({}, { width: 1200, height: 400 });
      grid.columns = [{ id: 'note', width: 200 }, ...cuts] as never;
      grid.data = { columns: { note }, rowCount: rows } as never;
      await grid.updateComplete;
      await frame();
      expect(shown(grid, 0, 'note')).to.equal(note[0]);
      const busy = watch();
      await grid.whenIdle();
      const blocked = await busy.stop();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${rows} rows, 60 cuts of text that is not Latin: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms${blocked.late}`,
      );
      expect(codes(grid.formulaIssues)).to.deep.equal([]);
      for (const k of [0, 1, 7]) {
        for (const row of [0, 5]) {
          expect(shown(grid, row, `c${k}`), `c${k}, row ${row}`).to.equal(
            note[row].slice(k, k + 8),
          );
        }
      }
      expect(blocked.task, 'longest task').to.be.lessThan(TEXT_MS);
      expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(TEXT_MS);
    });

    it('computes 64 columns again when the data is replaced, while the text of the first rows is let go, over 300,000 rows', async function () {
      this.timeout(180000);
      const rows = 300_000;
      const note = list(rows, (i) => noteOf(i, 80));
      const other = list(rows, (i) => noteOf(i + 3, 80));
      const grid = await mount({}, { width: 1200, height: 400 });
      grid.columns = [{ id: 'note', width: 200 }, ...defs(CUTS, 90)] as never;
      grid.data = { columns: { note }, rowCount: rows } as never;
      await grid.whenIdle();
      expect(shown(grid, 5, 'c7')).to.equal(CUTS[7].expect(note[5], 0));
      const busy = watch();
      grid.data = { columns: { note: other }, rowCount: rows } as never;
      await grid.whenIdle();
      const blocked = await busy.stop();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${rows} rows, 64 cuts computed again for other data: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms${blocked.late}`,
      );
      expect(codes(grid.formulaIssues)).to.deep.equal([]);
      expect(shown(grid, 5, 'c7')).to.equal(CUTS[7].expect(other[5], 0));
      expect(blocked.task, 'longest task').to.be.lessThan(TEXT_MS);
      expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(TEXT_MS);
    });

    it('computes text columns and the columns that read them, and sorts and filters by them, over 300,000 rows', async function () {
      this.timeout(180000);
      const rows = 300_000;
      const note = list(rows, (i) => noteOf(i, 80));
      // Eight pieces, and for each a text and a number that read it: the text of a piece goes
      // back to the Worker for them, and for the sort and the filter.
      const calculated = list(8, (k) => [
        { id: `piece${k}`, type: 'text', formula: `MID([note], ${k * 8 + 1}, 12)`, width: 110 },
        { id: `small${k}`, type: 'text', formula: `LOWER([piece${k}])`, width: 110 },
        { id: `size${k}`, type: 'number', formula: `LEN(TRIM([piece${k}]))`, width: 60 },
      ]).flat();
      const grid = await mount({}, { width: 1200, height: 400 });
      grid.columns = [{ id: 'note', width: 200 }, ...calculated] as never;
      grid.data = { columns: { note }, rowCount: rows } as never;
      await grid.updateComplete;
      await frame();
      expect(shown(grid, 0, 'note')).to.equal(note[0]);
      const busy = watch();
      await grid.whenIdle();
      expect(codes(grid.formulaIssues)).to.deep.equal([]);
      expect(shown(grid, 5, 'piece0')).to.equal(note[5].slice(0, 12));
      expect(shown(grid, 5, 'small0')).to.equal(note[5].slice(0, 12).toLowerCase());
      expect(shown(grid, 5, 'size0')).to.equal(String(trimmed(note[5].slice(0, 12)).length));
      grid.sort = [{ column: 'small7', direction: 'desc' }];
      await grid.whenIdle();
      const first = grid.getRow(0)?.rowId as number;
      expect(grid.getRow(0)?.rowId).to.be.a('number');
      grid.filters = { piece3: { kind: 'text', op: 'contains', value: 'HOTEL' } };
      await grid.whenIdle();
      const kept = note.filter((text) => text.slice(24, 36).toLowerCase().includes('hotel'));
      expect(grid.rowCount).to.equal(kept.length);
      expect(first).to.be.at.least(0);
      const blocked = await busy.stop();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${rows} rows, 8 pieces with 16 columns that read them, a sort and a filter: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms${blocked.late}`,
      );
      expect(blocked.task, 'longest task').to.be.lessThan(TEXT_MS);
      expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(TEXT_MS);
    });

    for (const rows of [250_000, 300_000]) {
      it(`computes 64 columns that each cut a short piece from one text column, over ${rows.toLocaleString('en-US')} rows`, async function () {
        this.timeout(180000);
        // Refused in 59 of 64 columns at 300,000 rows when a piece counted as long as its text.
        const note = list(rows, (i) => noteOf(i, 80));
        const grid = await mount({}, { width: 1200, height: 400 });
        grid.columns = [{ id: 'note', width: 200 }, ...defs(CUTS, 90)] as never;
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
          `[formula cost] ${rows} rows, 64 cuts: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms${blocked.late}`,
        );
        expect(codes(grid.formulaIssues)).to.deep.equal([]);
        for (const k of [0, 1, 7]) {
          for (const row of [0, 5]) {
            expect(shown(grid, row, `c${k}`), `c${k}, row ${row}`).to.equal(
              CUTS[k].expect(note[row], 0),
            );
          }
        }
        expect(blocked.task, 'longest task').to.be.lessThan(TEXT_MS);
        expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(TEXT_MS);
      });
    }

    it('computes four text columns just under the bound of a gigabyte, and refuses a fifth', async function () {
      this.timeout(180000);
      const rows = 1_000_000;
      // A column of 239 characters a row takes 255 bytes a row: four take 1,020,000,000 of the
      // 1,073,741,824 bytes the text of calculated columns may take, and a fifth goes over.
      const note = list(rows, (i) => noteOf(i, 239));
      const grid = await mount({}, { width: 1200, height: 400 });
      grid.columns = [{ id: 'note', width: 200 }, ...defs(WHOLE_TEXT)] as never;
      grid.data = { columns: { note }, rowCount: rows } as never;
      await grid.updateComplete;
      await frame();
      expect(shown(grid, 0, 'note')).to.equal(note[0]);
      const busy = watch();
      await grid.whenIdle();
      const blocked = await busy.stop();
      // eslint-disable-next-line no-console
      console.log(
        `[formula cost] ${rows} rows, text at the bound: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms${blocked.late}`,
      );
      expect(codes(grid.formulaIssues)).to.deep.equal(['c4: too-expensive']);
      for (const column of WHOLE_TEXT.slice(0, 4)) {
        for (const row of [0, 5]) {
          expect(shown(grid, row, column.id), `${column.id}, row ${row}`).to.equal(
            column.expect(note[row], 0),
          );
        }
      }
      expect(shown(grid, 0, 'c4')).to.equal('#ERROR');
      expect(blocked.task, 'longest task').to.be.lessThan(DATA_MS);
      expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(DATA_MS);
    });

    // 18,500 rows are computed on the page and 60,000 in the Worker, which counts the text it
    // makes and says so with every stretch of rows it hands over.
    for (const [rows, length] of [
      [18_500, 10_000],
      [60_000, 3_300],
    ]) {
      it(`stops a column whose text turns out three times its estimate, at the bound, over ${rows.toLocaleString('en-US')} rows`, async function () {
        this.timeout(180000);
        // "ΐ" is three characters in capitals, and the estimate takes text in capitals for as
        // long as it was: 10,000 of them a row over 18,500 rows are 370,296,000 bytes by the
        // estimate (two a character and 16 a cell), and 3,300 over 60,000 rows 396,960,000, so
        // the column is accepted. The text itself is three times as long, 1,110,296,000 and
        // 1,188,960,000 bytes: the grid counts it while it computes and stops the column at the
        // bound. (Counted in characters, 555 and 594 million, it would not.)
        const text = 'ΐ'.repeat(length);
        // (The grid says a thing on the console once, so each case has a column of its own name.)
        const shout = `shout${rows}`;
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
            { id: shout, type: 'text', formula: 'UPPER([t])', width: 200 },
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
            `[formula cost] ${rows} rows, text three times its estimate: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms${blocked.late}`,
          );
          expect(codes(grid.formulaIssues)).to.deep.equal([`${shout}: too-expensive`]);
          expect(shown(grid, 0, shout)).to.equal('#ERROR');
          expect(shown(grid, 0, 'length')).to.equal(String(length));
          expect(warnings.filter((line) => line.includes('not computed'))[0]).to.match(
            new RegExp(
              `"${shout}" not computed: .* would take more than 1073741824 bytes of memory`,
            ),
          );
          expect(blocked.task, 'longest task').to.be.lessThan(TEXT_MS);
          expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(TEXT_MS);
        } finally {
          console.warn = warn;
        }
      });
    }
  });
}
