import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFormulaIssue } from '../src/index';
import { mount } from './helpers';

/**
 * Calculated columns never keep the page busy: rows are painted before the columns are complete,
 * what would cost too much is refused before anything is computed, and what is accepted is
 * computed between pauses. Sizes here are small; formula-cost.test.ts holds the verdicts for
 * 250,000 and 1,000,000 rows, and test/heavy the rows themselves.
 *
 * The suite runs twice. In every run (fixes-formulas.test.ts) it holds what is shown, what is
 * refused and why, and that the page was never kept busy for anything like the time the work
 * refused or sliced would take: no task and no wait of a timer of a second. In the heavy run
 * (test/heavy/fixes-formulas-frames.test.ts), on a quiet machine, the same tests hold the page
 * to frames: 100 ms.
 */

const list = <T>(n: number, item: (i: number) => T) => Array.from({ length: n }, (_, i) => item(i));
const nest = (name: string, depth: number, inner: string) =>
  `${`${name}(`.repeat(depth)}${inner}${')'.repeat(depth)}`;
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
/**
 * Wait, a frame at a time, until a cell has its text: the cells in view are computed within a
 * few milliseconds a paint, so the last of them may take a few paints.
 */
async function filled(grid: AeGrid, row: number, column: string): Promise<void> {
  for (let i = 0; i < 60 && !grid.getCellElement(row, column)?.textContent; i++) await frame();
}
const shown = (grid: AeGrid, row: number, column: string) =>
  grid.getCellElement(row, column)?.textContent ?? null;
const codes = (issues: readonly AeGridFormulaIssue[]) =>
  issues.map((issue) => `${issue.columnId}: ${issue.code}`);

/**
 * How long the page was kept busy while something ran: the longest task the browser reports
 * (50 ms and more), the longest wait of a 5 ms timer, and the longest wait for a frame.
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

/**
 * The bounds on time of the suite.
 *
 * `block`: the longest task and the longest wait of a 5 ms timer while calculated columns are
 * refused or computed, in ms. The budget of the grid is 50 ms. `FRAMES` allows twice that and
 * is for a quiet machine. `EVERY_RUN` is a second: with a second copy of the whole suite
 * running beside it on four cores the longest wait measured was 54 ms and no task reached
 * 50 ms; held to two cores with two busy loops on them, 76 ms. So the bound is thirteen times
 * what a loaded machine shows, and it still tells a page that answers from one that does the
 * work in one piece: the shapes of this file took ten seconds to minutes that way.
 *
 * `refused`: how long a refusal may take from the data to an idle grid, in ms. 8 to 180 ms
 * were measured under that load and 261 ms on the two busy cores, for work of ten seconds and
 * more.
 */
export interface FormulaTimeBounds {
  block: number;
  refused: number;
}
export const EVERY_RUN: FormulaTimeBounds = { block: 1000, refused: 5000 };
export const FRAMES: FormulaTimeBounds = { block: 100, refused: 2000 };

/**
 * The shapes that froze the page: a text column `t`, a first calculated column that makes long
 * text from it, and 63 more with the same expensive formula.
 */
const freezeColumns = (first: string, rest: string) => [
  { id: 't', width: 120 },
  { id: 'c0', type: 'text' as const, formula: first, width: 120 },
  ...list(63, (i) => ({ id: `c${i + 1}`, formula: rest, width: 90 })),
];
const SHAPES = {
  'case changes of long text': {
    text: 'x'.repeat(2000),
    first: `CONCAT(${list(16, () => '[t]').join(',')})`,
    rest: list(3, () => `LEN(${nest('UPPER', 22, nest('LOWER', 22, '[c0]'))})`).join('+'),
    rows: 200,
  },
  'trimming long text': {
    text: `${' '.repeat(1999)}x`,
    first: `CONCAT(${list(16, () => '[t]').join(',')})`,
    rest: list(3, () => `LEN(${nest('TRIM', 44, '[c0]')})`).join('+'),
    rows: 5000,
  },
  'long text read as a number, joined first': {
    text: `${'1'.repeat(1999)}x`,
    first: `CONCAT(${list(15, () => '[t]').join(',')})`,
    rest: list(100, () => '[c0]').join('+'),
    rows: 200,
  },
};

/** The suite, held to these bounds on time. */
export function fixesFormulas(title: string, bounds: FormulaTimeBounds): void {
  const BLOCK_MS = bounds.block;
  describe(title, () => {
    describe('rows before calculated columns', () => {
      const ROWS = 60_000;
      const columnar = () => {
        const id = new Uint32Array(ROWS);
        const price = new Float64Array(ROWS);
        const qty = new Float64Array(ROWS);
        const name: string[] = [];
        for (let i = 0; i < ROWS; i++) {
          id[i] = i;
          price[i] = ((Math.imul(i + 1, 2654435761) >>> 0) % 100000) / 100;
          qty[i] = (Math.imul(i + 7, 40503) >>> 0) % 500;
          name.push(`Customer ${i}`);
        }
        return { columns: { id, name, price, qty }, rowCount: ROWS };
      };
      const base = [
        { id: 'id', type: 'number' as const, width: 90 },
        { id: 'name', width: 140 },
        { id: 'price', type: 'number' as const, width: 90 },
        { id: 'qty', type: 'number' as const, width: 90 },
      ];
      // Enough work for the Worker that the page is certainly ahead of it.
      const calculated = [
        { id: 'total', type: 'number' as const, formula: '[price] * [qty]', width: 110 },
        {
          id: 'label',
          type: 'text' as const,
          formula: 'CONCAT(UPPER([name]), " / ", IF([qty] > 250, "high", "low"))',
          width: 200,
        },
        ...list(8, (i) => ({
          id: `w${i}`,
          formula: list(12, () => 'LEN(TRIM(LOWER(UPPER([label]))))').join(' + '),
          width: 70,
        })),
      ];
      const number = (text: string | null) => Number(String(text).replace(/,/g, ''));

      it('paints the rows and the calculated cells in view while the columns are computed', async function () {
        this.timeout(60000);
        const data = columnar();
        const grid = await mount({}, { width: 1000, height: 400 });
        grid.columns = [...base, ...calculated] as never;
        grid.data = data as never;
        await grid.updateComplete;
        await frame();
        // The rows are there at once, and the grid says that it is still working.
        expect(grid.getAttribute('aria-busy')).to.equal('true');
        expect(shown(grid, 0, 'name')).to.equal('Customer 0');
        // So are the calculated cells of the rows in view, long before the columns are complete.
        await filled(grid, 3, 'label');
        await filled(grid, 0, 'w0');
        expect(grid.getAttribute('aria-busy')).to.equal('true');
        expect(number(shown(grid, 0, 'total'))).to.be.closeTo(
          data.columns.price[0] * data.columns.qty[0],
          0.01,
        );
        expect(shown(grid, 3, 'label')).to.equal(
          `CUSTOMER 3 / ${data.columns.qty[3] > 250 ? 'high' : 'low'}`,
        );
        await grid.whenIdle();
        // Complete: not busy, and the cells read the same.
        expect(grid.hasAttribute('aria-busy')).to.equal(false);
        expect(shown(grid, 3, 'label')).to.equal(
          `CUSTOMER 3 / ${data.columns.qty[3] > 250 ? 'high' : 'low'}`,
        );
        expect(shown(grid, 0, 'w0')).to.equal(String(12 * shown(grid, 0, 'label')!.length));
        expect(grid.formulaIssues).to.deep.equal([]);
      });

      it('answers a sort by a calculated column, a filter on one and an aggregate of one exactly', async function () {
        this.timeout(60000);
        const data = columnar();
        const grid = await mount({}, { width: 1000, height: 400 });
        grid.columns = [
          ...base,
          { ...calculated[0], aggregate: 'sum' as const },
          calculated[1],
        ] as never;
        grid.data = data as never;
        // Asked for before the columns can be complete.
        grid.sort = [{ column: 'total', direction: 'desc' }];
        grid.grandTotal = true;
        await grid.whenIdle();
        const totals = Array.from(data.columns.price, (price, i) => price * data.columns.qty[i]);
        const order = totals.map((_, i) => i).sort((a, b) => totals[b] - totals[a] || a - b);
        expect(number(shown(grid, 0, 'id'))).to.equal(order[0]);
        expect(number(shown(grid, 0, 'total'))).to.be.closeTo(totals[order[0]], 0.01);
        expect(number(shown(grid, 1, 'total'))).to.be.closeTo(totals[order[1]], 0.01);
        grid.filters = { label: { kind: 'text', op: 'endsWith', value: 'high' } } as never;
        await grid.whenIdle();
        const high = order.filter((i) => data.columns.qty[i] > 250);
        // (The rows and the total row.)
        expect(grid.rowCount).to.equal(high.length + 1);
        expect(number(shown(grid, 0, 'total'))).to.be.closeTo(totals[high[0]], 0.01);
        const sum = high.reduce((acc, i) => acc + totals[i], 0);
        const last = grid.getRow(grid.rowCount - 1) as unknown as {
          kind: string;
          aggregates: Record<string, number>;
        };
        expect(last.kind).to.equal('total');
        expect(last.aggregates.total).to.be.closeTo(sum, 1);
      });

      it('has a write made while the columns are computed in the result', async function () {
        this.timeout(60000);
        const data = columnar();
        const grid = await mount({ rowId: 'id' }, { width: 1000, height: 400 });
        grid.columns = [...base, ...calculated] as never;
        grid.data = data as never;
        await grid.updateComplete;
        await frame();
        expect(grid.getAttribute('aria-busy')).to.equal('true');
        const result = grid.applyEdits([
          { rowId: 2, columnId: 'qty', value: 400 },
          { rowId: 2, columnId: 'name', value: 'Changed' },
        ]);
        expect(result.rejected).to.deep.equal([]);
        await grid.whenIdle();
        expect(number(shown(grid, 2, 'total'))).to.be.closeTo(data.columns.price[2] * 400, 0.01);
        expect(shown(grid, 2, 'label')).to.equal('CHANGED / high');
        expect(shown(grid, 2, 'w3')).to.equal(String(12 * 'CHANGED / high'.length));
        // And a sort by the column has the row where its new value belongs.
        grid.sort = [{ column: 'label', direction: 'asc' }];
        await grid.whenIdle();
        expect(shown(grid, 0, 'label')).to.equal('CHANGED / high');
      });

      it('shows the cells of calculated columns added to a grid at once, and reports issues once', async function () {
        this.timeout(60000);
        const data = columnar();
        const grid = await mount({ columns: base, data } as never, { width: 1000, height: 400 });
        const reports: string[][] = [];
        grid.addEventListener('ae-grid-formula-issues', (event) => {
          reports.push(codes((event as CustomEvent).detail.issues));
        });
        grid.columns = [
          ...base,
          ...calculated,
          { id: 'broken', formula: '[price] +' },
          { id: 'after', formula: '[broken] * 2' },
        ] as never;
        await grid.updateComplete;
        await frame();
        expect(grid.getAttribute('aria-busy')).to.equal('true');
        expect(shown(grid, 1, 'name')).to.equal('Customer 1');
        await filled(grid, 1, 'label');
        expect(grid.getAttribute('aria-busy')).to.equal('true');
        expect(number(shown(grid, 1, 'total'))).to.be.closeTo(
          data.columns.price[1] * data.columns.qty[1],
          0.01,
        );
        expect(shown(grid, 1, 'label')).to.match(/^CUSTOMER 1 \/ (high|low)$/);
        await grid.whenIdle();
        expect(reports).to.deep.equal([['broken: syntax', 'after: depends-on-error']]);
      });
    });

    describe('formulas that froze the page', () => {
      for (const [name, shape] of Object.entries(SHAPES)) {
        it(`refuses ${name} before computing it, without keeping the page busy`, async function () {
          this.timeout(60000);
          const grid = await mount({ columns: freezeColumns(shape.first, shape.rest) } as never, {
            width: 1000,
            height: 400,
          });
          const busy = watch();
          const started = performance.now();
          grid.data = list(shape.rows, () => ({ t: shape.text }));
          await grid.whenIdle();
          const idle = performance.now() - started;
          const blocked = await busy.stop();
          // eslint-disable-next-line no-console
          console.log(
            `[fixes formulas] ${name}, ${shape.rows} rows: idle after ${Math.round(idle)} ms, longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms`,
          );
          expect(blocked.task, 'longest task').to.be.lessThan(BLOCK_MS);
          expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(BLOCK_MS);
          // Not computed: the answer was there in no time, for work that took ten seconds and more.
          expect(idle).to.be.lessThan(bounds.refused);
          const issues = grid.formulaIssues;
          expect(issues.length).to.be.at.least(63);
          expect(issues.filter((issue) => issue.code === 'too-expensive').length).to.be.at.least(1);
          expect(
            issues.every((issue) => ['too-expensive', 'depends-on-error'].includes(issue.code)),
          ).to.equal(true);
          expect(issues.find((issue) => issue.columnId === 'c5')?.message).to.be.a('string');
          expect(['#ERROR', '#REF!']).to.include(shown(grid, 0, 'c5'));
          expect(shown(grid, 0, 't')).to.equal(shape.text);
        });
      }

      it('names the bound in formulaIssues and in the cell', async () => {
        const shape = SHAPES['case changes of long text'];
        const grid = await mount(
          {
            columns: freezeColumns(shape.first, shape.rest).slice(0, 4),
            data: list(20, () => ({ t: shape.text })),
          } as never,
          { width: 800, height: 300 },
        );
        expect(codes(grid.formulaIssues)).to.deep.equal(['c1: too-expensive', 'c2: too-expensive']);
        expect(grid.formulaIssues[0].message).to.equal(
          'Over these rows the calculated columns would take too much work or hold too much text',
        );
        // The text column they read is computed: only what goes over a bound is refused.
        expect(shown(grid, 0, 'c0')).to.match(/^x{100}/);
        const cell = grid.getCellElement(0, 'c1') as HTMLElement;
        expect(cell.textContent).to.equal('#ERROR');
      });

      it('computes a set the bounds accept between pauses', async function () {
        this.timeout(120000);
        // Long text read as a number, 160 times a row in each of 63 columns: within the bounds
        // at this size, and a second or more of work.
        const text = `${'0'.repeat(1999)}7`;
        const grid = await mount(
          { columns: freezeColumns('[t]', list(160, () => '[t]').join('+')) } as never,
          { width: 1000, height: 400 },
        );
        const busy = watch();
        const started = performance.now();
        grid.data = list(40, () => ({ t: text }));
        await grid.whenIdle();
        const idle = performance.now() - started;
        const blocked = await busy.stop();
        // eslint-disable-next-line no-console
        console.log(
          `[fixes formulas] accepted set, 40 rows: idle after ${Math.round(idle)} ms, longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms`,
        );
        expect(grid.formulaIssues).to.deep.equal([]);
        expect(shown(grid, 0, 'c1')).to.equal('1120');
        expect(shown(grid, 9, 'c5')).to.equal('1120');
        expect(blocked.task, 'longest task').to.be.lessThan(BLOCK_MS);
        expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(BLOCK_MS);
        // The work was done, in the background: sorting by one of the columns is exact after.
        // (The last of the columns is far to the right: sorted by, not looked at.)
        grid.sort = [{ column: 'c63', direction: 'desc' }];
        await grid.whenIdle();
        expect(grid.view.sort).to.deep.equal([{ column: 'c63', direction: 'desc' }]);
        expect(shown(grid, 0, 'c5')).to.equal('1120');
      });
    });

    describe('text that would fill the memory', () => {
      it('refuses a column whose text would be too much over the rows, by estimate', async function () {
        this.timeout(60000);
        // 650 characters joined 50 times are 32,500 a row, and 16 bytes for the cell: more than
        // the 1,073,741,824 bytes the text of calculated columns may take from 33,022 rows on.
        const text = 'k'.repeat(650);
        const columns = [
          { id: 't', width: 120 },
          { id: 'j', type: 'text' as const, formula: `CONCAT(${list(50, () => '[t]').join(',')})` },
          { id: 'n', formula: 'LEN([t]) * 2' },
          { id: 'length', formula: 'LEN([j])' },
        ];
        const grid = await mount({ columns, data: list(500, () => ({ t: text })) } as never);
        // Far below the bound it is computed.
        expect(grid.formulaIssues).to.deep.equal([]);
        expect(shown(grid, 0, 'length')).to.equal('32500');
        // Rows assigned later are held against the bound again.
        const busy = watch();
        grid.data = list(34_000, () => ({ t: text }));
        await grid.whenIdle();
        const blocked = await busy.stop();
        expect(codes(grid.formulaIssues)).to.deep.equal([
          'j: too-expensive',
          'length: depends-on-error',
        ]);
        expect(shown(grid, 0, 'j')).to.equal('#ERROR');
        expect(shown(grid, 0, 'length')).to.equal('#REF!');
        // The other columns are computed.
        expect(shown(grid, 0, 'n')).to.equal('1300');
        expect(blocked.task, 'longest task').to.be.lessThan(BLOCK_MS);
        // And fewer rows bring it back.
        grid.data = list(500, () => ({ t: text }));
        await grid.whenIdle();
        expect(grid.formulaIssues).to.deep.equal([]);
        expect(shown(grid, 0, 'j')).to.match(/^k{100}/);
        expect(shown(grid, 0, 'length')).to.equal('32500');
      });

      it('stops a chain of columns that multiply their text where the bound is reached', async function () {
        this.timeout(60000);
        const join = (count: number, from: string) =>
          `CONCAT(${list(count, () => `[${from}]`).join(',')})`;
        const columns = [
          { id: 't', width: 100 },
          { id: 'd1', type: 'text' as const, formula: join(2, 't'), width: 60 },
          { id: 'd2', type: 'text' as const, formula: join(16, 'd1'), width: 60 },
          { id: 'd3', type: 'text' as const, formula: join(4, 'd2'), width: 60 },
          { id: 'd4', type: 'text' as const, formula: join(25, 'd3'), width: 60 },
          { id: 'd5', type: 'text' as const, formula: join(2, 'd4'), width: 60 },
          { id: 'length', formula: 'LEN([d3])', width: 60 },
        ];
        const grid = await mount(
          { columns, data: list(33_000, () => ({ t: 'abcdefghij' })) } as never,
          { width: 1500, height: 300 },
        );
        // 20, 320 and 1,280 characters a row are 53 million over 33,000 rows; 32,000 more a row
        // would be a gigabyte.
        expect(codes(grid.formulaIssues)).to.deep.equal([
          'd4: too-expensive',
          'd5: depends-on-error',
        ]);
        expect(shown(grid, 0, 'd3')).to.match(/^(abcdefghij){10}/);
        expect(shown(grid, 0, 'length')).to.equal('1280');
        expect(shown(grid, 0, 'd4')).to.equal('#ERROR');
        expect(shown(grid, 0, 'd5')).to.equal('#REF!');
      });

      it('holds the plan against the bounds again when text a formula reads is written', async function () {
        this.timeout(60000);
        const grid = await mount({
          rowId: 'id',
          columns: [
            { id: 'id', type: 'number' as const },
            { id: 't' },
            { id: 'u', formula: 'LEN(UPPER([t]))' },
          ],
          data: list(10, (i) => ({ id: i, t: 'short' })),
        } as never);
        expect(shown(grid, 4, 'u')).to.equal('5');
        // Text so long that one row of the column would take more than a row may.
        const long = 'y'.repeat(2_100_000);
        const busy = watch();
        grid.applyEdits([{ rowId: 4, columnId: 't', value: long }]);
        await grid.whenIdle();
        const blocked = await busy.stop();
        expect(codes(grid.formulaIssues)).to.deep.equal(['u: too-expensive']);
        expect(shown(grid, 4, 'u')).to.equal('#ERROR');
        expect(shown(grid, 0, 'u')).to.equal('#ERROR');
        expect(blocked.task, 'longest task').to.be.lessThan(BLOCK_MS);
        // Written back, the column is computed again.
        grid.applyEdits([{ rowId: 4, columnId: 't', value: 'longer' }]);
        await grid.whenIdle();
        expect(grid.formulaIssues).to.deep.equal([]);
        expect(shown(grid, 4, 'u')).to.equal('6');
        expect(shown(grid, 0, 'u')).to.equal('5');
      });
    });

    describe('calculated columns of the size an agent document may have', () => {
      // 5,000 rows are what a document may carry, and its validator accepts calculated columns
      // of up to 500,000,000 steps by the estimate of `formula-cost.ts` (`DOCUMENT_FORMULA_STEPS`).
      const ROWS = 5000;

      it('computes capitals of long notes in a moment', async function () {
        this.timeout(60000);
        // Three columns of UPPER over notes of 400 characters: 102,030,000 steps by the estimate.
        const note = (row: number) =>
          `${'a note of some length. '.repeat(18).slice(0, 394)}${100000 + row}`;
        const grid = await mount({}, { width: 1000, height: 400 });
        const started = performance.now();
        grid.columns = [
          { id: 'note', width: 200 },
          ...list(3, (i) => ({
            id: `shout${i}`,
            type: 'text',
            formula: 'UPPER([note])',
            width: 200,
          })),
          { id: 'length', formula: 'LEN([shout2])', width: 90 },
        ] as never;
        grid.data = list(ROWS, (row) => ({ note: note(row) })) as never;
        await grid.whenIdle();
        const idle = performance.now() - started;
        // eslint-disable-next-line no-console
        console.log(
          `[fixes formulas] three columns of capitals, 5,000 notes: idle after ${Math.round(idle)} ms`,
        );
        expect(grid.formulaIssues).to.deep.equal([]);
        expect(shown(grid, 0, 'shout0')).to.match(/^A NOTE OF SOME LENGTH\. A NOTE/);
        expect(shown(grid, 3, 'length')).to.equal('400');
        grid.sort = [{ column: 'shout2', direction: 'desc' }];
        await grid.whenIdle();
        expect(shown(grid, 0, 'note')).to.match(/104999$/);
      });

      it('paints the rows first and computes a document of the slowest formulas between pauses', async function () {
        this.timeout(120000);
        // Arithmetic on columns without a type, whose numbers are read as text, is what a step is
        // slowest for: 120 values and their operators in each of 46 columns are 494,730,000 steps
        // by the estimate, and a second or more of work.
        const formula = list(60, () => '[p] * [n]').join(' + ');
        const grid = await mount({}, { width: 1000, height: 400 });
        const busy = watch();
        const started = performance.now();
        grid.columns = [
          { id: 'p', width: 90 },
          { id: 'n', width: 90 },
          ...list(46, (i) => ({ id: `c${i}`, formula, width: 110 })),
        ] as never;
        grid.data = list(ROWS, (row) => ({ p: row % 90, n: 1234.5 + row })) as never;
        await grid.updateComplete;
        await frame();
        // The rows are there at once, and the cells in view long before the columns are complete.
        expect(shown(grid, 4, 'p')).to.equal('4');
        await filled(grid, 4, 'c0');
        expect(grid.getAttribute('aria-busy')).to.equal('true');
        expect(shown(grid, 4, 'c0')).to.equal(String(60 * 4 * 1238.5));
        await grid.whenIdle();
        const idle = performance.now() - started;
        const blocked = await busy.stop();
        // eslint-disable-next-line no-console
        console.log(
          `[fixes formulas] a document of arithmetic at its budget: idle after ${Math.round(idle)} ms, longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms`,
        );
        expect(grid.formulaIssues).to.deep.equal([]);
        expect(blocked.task, 'longest task').to.be.lessThan(BLOCK_MS);
        expect(blocked.timer, 'longest wait of a timer').to.be.lessThan(BLOCK_MS);
        // The last of the columns is complete too: sorted by, not looked at.
        grid.sort = [{ column: 'c45', direction: 'desc' }];
        await grid.whenIdle();
        expect(shown(grid, 0, 'p')).to.equal('89');
      });

      it('joins many small pieces of text without a pause for the memory they leave', async function () {
        this.timeout(120000);
        // Fifty numbers written out and joined, in each of 11 columns: 5,500,000 pieces. A
        // result is one piece of text, so the pieces are gone as soon as it is made.
        const grid = await mount({}, { width: 1000, height: 400 });
        const busy = watch();
        grid.columns = [
          { id: 'n', type: 'number', width: 90 },
          { id: 'length', formula: 'LEN([c10])', width: 90 },
          ...list(11, (i) => ({
            id: `c${i}`,
            type: 'text',
            formula: `CONCAT(${list(50, () => '[n] / 3').join(',')})`,
            width: 110,
          })),
        ] as never;
        grid.data = list(ROWS, (row) => ({ n: row + 1 })) as never;
        await grid.whenIdle();
        const blocked = await busy.stop();
        // eslint-disable-next-line no-console
        console.log(
          `[fixes formulas] numbers joined as text: longest task ${blocked.task} ms, timer gap ${blocked.timer} ms, frame gap ${blocked.frame} ms`,
        );
        expect(grid.formulaIssues).to.deep.equal([]);
        expect(shown(grid, 0, 'length')).to.equal(String(50 * String(1 / 3).length));
        expect(shown(grid, 2, 'length')).to.equal('50');
        expect(blocked.task, 'longest task').to.be.lessThan(BLOCK_MS);
      });
    });
  });
}
