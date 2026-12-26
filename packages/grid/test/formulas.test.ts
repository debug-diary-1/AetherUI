import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridFormulaIssue } from '../src/index';
import { mount, nextEvent, root, scrollTo } from './helpers';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Order {
  id: string;
  price: number | null;
  qty: number | null;
  discount: number | null;
  name: string | null;
  placed: string | null;
  paid: boolean | null;
}

const NAMES = ['ada', 'Ada', 'grace', 'Linus', 'item 10', 'zoe', 'Bob', '12'];

/** Deterministic rows. Every number is a multiple of 1/8, so arithmetic on them is exact. */
function orders(count: number): Order[] {
  const out: Order[] = [];
  for (let i = 0; i < count; i++) {
    const h = (Math.imul(i + 1, 2654435761) >>> 0) % 100000;
    out.push({
      id: `o${i}`,
      price: h % 13 === 0 ? null : (h % 1000) / 4,
      qty: h % 11 === 0 ? null : h % 7,
      discount: h % 5 === 0 ? null : (h % 4) / 8,
      name: h % 9 === 0 ? null : NAMES[h % NAMES.length],
      placed:
        h % 17 === 0
          ? null
          : `202${h % 4}-${String((h % 12) + 1).padStart(2, '0')}-${String((h % 28) + 1).padStart(2, '0')}`,
      paid: h % 6 === 0 ? null : h % 2 === 0,
    });
  }
  return out;
}

const base: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 80 },
  { id: 'price', header: 'Price', type: 'number', width: 90 },
  { id: 'qty', header: 'Qty', type: 'number', width: 70 },
  { id: 'discount', header: 'Discount', type: 'number', width: 90 },
  { id: 'name', header: 'Name', width: 100 },
  { id: 'placed', header: 'Placed', type: 'date', width: 110 },
  { id: 'paid', header: 'Paid', type: 'boolean', width: 70 },
];

/** How a value is written by a raw CSV export. */
const written = (value: unknown): string =>
  value === null || value === undefined || value === '' ? '' : String(value);

/** The raw values of columns, one array per row, read through a CSV export of the view. */
async function exported(grid: AeGrid, ids: string[]): Promise<string[][]> {
  const blob = await grid.exportCsv({
    columns: ids,
    headers: false,
    delimiter: '\t',
    guardFormulas: false,
  } as never);
  const text = await blob.text();
  return text
    .split('\r\n')
    .slice(0, -1)
    .map((line) =>
      line
        .split('\t')
        // A field that starts or ends with a space is quoted.
        .map((field) => (/^".*"$/.test(field) ? field.slice(1, -1).replace(/""/g, '"') : field)),
    );
}

/** The raw values of one column for a range of displayed rows. */
async function exportedRange(
  grid: AeGrid,
  id: string,
  from: number,
  to: number,
): Promise<string[]> {
  grid.ranges = [{ startRow: from, endRow: to, startColumn: id, endColumn: id }];
  const blob = await grid.exportCsv({
    scope: 'range',
    headers: false,
    delimiter: '\t',
    guardFormulas: false,
  } as never);
  grid.ranges = [];
  return (await blob.text()).split('\r\n').slice(0, -1);
}

async function warnings(run: () => Promise<void>): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await run();
  } finally {
    console.warn = original;
  }
  return seen;
}

const n0 = (value: number | null) => value ?? 0;

/** Ids of the displayed rows from `from` up to `to`. */
function rowIds(grid: AeGrid, from = 0, to = grid.rowCount): unknown[] {
  const out: unknown[] = [];
  for (let i = from; i < Math.min(to, grid.rowCount); i++) out.push(grid.getRow(i)?.rowId);
  return out;
}

/** Replace the browser clipboard for one test, recording what is written. */
function fakeClipboard() {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
  const written: { text: string | null; html: string | null } = { text: null, html: null };
  const fake = {
    async write(items: ClipboardItem[]) {
      const item = items[0];
      written.text = await (await item.getType('text/plain')).text();
      written.html = item.types.includes('text/html')
        ? await (await item.getType('text/html')).text()
        : null;
    },
    async writeText(text: string) {
      written.text = text;
    },
  };
  Object.defineProperty(navigator, 'clipboard', { value: fake, configurable: true });
  return {
    written,
    restore() {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
      if (original) Object.defineProperty(Navigator.prototype, 'clipboard', original);
    },
  };
}
const day = 86_400_000;

describe('ae-grid calculated columns', () => {
  describe('the formula language', () => {
    it('computes constants by the documented rules', async () => {
      const cases: Array<[formula: string, expected: string, type?: AeGridColumn['type']]> = [
        // Precedence and associativity.
        ['2 + 3 * 4', '14'],
        ['(2 + 3) * 4', '20'],
        ['10 - 4 - 3', '3'],
        ['2 * -3', '-6'],
        ['-2 ^ 2', '4'],
        ['2 ^ 3 ^ 2', '64'],
        ['2 ^ -1', '0.5'],
        ['1e3 + .5', '1000.5'],
        ['+7', '7'],
        // Floating point is IEEE 754 double precision, as written.
        ['0.1 + 0.2', '0.30000000000000004'],
        ['0.1 * 3', '0.30000000000000004'],
        ['1 / 3', '0.3333333333333333'],
        ['9007199254740992 + 1', '9007199254740992'],
        // Division, remainder (sign of the divisor), powers.
        ['7 / 2', '3.5'],
        ['1 / 0', '#DIV/0!'],
        ['0 / 0', '#DIV/0!'],
        ['7 % 0', '#DIV/0!'],
        ['7 % 3', '1'],
        ['-7 % 3', '2'],
        ['7 % -3', '-2'],
        ['5.5 % 2', '1.5'],
        ['1e308 * 10', '#NUM!'],
        ['(0 - 8) ^ 0.5', '#NUM!'],
        ['0 ^ -1', '#NUM!'],
        ['0 * -1', '0'],
        // Text and booleans in arithmetic.
        ['"12" + 1', '13'],
        ['" 1.5e1 " * 2', '30'],
        ['"x" + 1', '#VALUE!'],
        ['"" + 1', '#VALUE!'],
        ['"0x10" + 1', '#VALUE!'],
        ['TRUE + 1', '2'],
        ['false + 1', '1'],
        // Comparisons: text ignores case; kinds order number, text, boolean.
        ['"Ada" = "ADA"', 'true', 'boolean'],
        ['"a" < "B"', 'true', 'boolean'],
        ['1 = "1"', 'false', 'boolean'],
        ['1 <> "1"', 'true', 'boolean'],
        ['2 != 2', 'false', 'boolean'],
        ['999 < "a"', 'true', 'boolean'],
        ['"zzz" < FALSE', 'true', 'boolean'],
        ['2 >= 2', 'true', 'boolean'],
        ['2 <= 1', 'false', 'boolean'],
        // AND, OR, NOT.
        ['TRUE AND 0', 'false', 'boolean'],
        ['0 OR "true"', 'true', 'boolean'],
        ['NOT 0', 'true', 'boolean'],
        ['not 1 = 2', 'true', 'boolean'],
        ['1 or 1 / 0', 'true', 'boolean'],
        ['0 and 1 / 0', 'false', 'boolean'],
        ['1 and 1 / 0', '#DIV/0!', 'boolean'],
        ['"maybe" AND TRUE', '#VALUE!', 'boolean'],
        // Functions on numbers.
        ['ROUND(2.5)', '3'],
        ['ROUND(-2.5)', '-3'],
        ['ROUND(0.5)', '1'],
        ['ROUND(-0.4)', '0'],
        ['ROUND(1.005, 2)', '1.01'],
        ['ROUND(2.675, 2)', '2.68'],
        ['ROUND(1234.5678, -2)', '1200'],
        ['ROUND(1234.5678, 2)', '1234.57'],
        ['ROUND(123456789012345678)', '123456789012345680'],
        ['FLOOR(-1.5)', '-2'],
        ['FLOOR(1.5)', '1'],
        ['CEIL(-1.5)', '-1'],
        ['CEIL(-0.5)', '0'],
        ['CEIL(1.2)', '2'],
        ['ABS(0 - 3)', '3'],
        ['MIN(3, 1, 2)', '1'],
        ['MAX(3, "10", 2)', '10'],
        ['MAX(1, "x")', '#VALUE!'],
        // IF and COALESCE evaluate only what they return.
        ['IF(1 > 2, 1 / 0, 5)', '5'],
        ['IF(1 < 2, 5, 1 / 0)', '5'],
        ['IF(1 > 2, 5)', ''],
        ['IF("x", 1, 2)', '#VALUE!'],
        ['COALESCE("", 7, 1 / 0)', '7'],
        // Text functions.
        ['LEN("héllo")', '5'],
        ['LEN(12.5)', '4'],
        ['LOWER("ÀB")', 'àb', 'text'],
        ['UPPER("straße")', 'STRASSE', 'text'],
        ['TRIM("  a   b  ")', 'a b', 'text'],
        ['CONCAT("a", 1, TRUE, 0.5)', 'a1true0.5', 'text'],
        ['LEFT("abc")', 'a', 'text'],
        ['LEFT("abc", 2)', 'ab', 'text'],
        ['LEFT("abc", 9)', 'abc', 'text'],
        ['LEFT("abc", 0)', '', 'text'],
        ['LEFT("abc", 0 - 1)', '#VALUE!', 'text'],
        ['RIGHT("abc", 2)', 'bc', 'text'],
        ['RIGHT("abc", 0)', '', 'text'],
        ['MID("abcdef", 2, 3)', 'bcd', 'text'],
        ['MID("abc", 3, 9)', 'c', 'text'],
        ['MID("abc", 0, 1)', '#VALUE!', 'text'],
        // Dates, in UTC.
        ['YEAR("2024-02-29")', '2024'],
        ['MONTH("2024-02-29")', '2'],
        ['DAY("2024-02-29T23:59:59Z")', '29'],
        ['YEAR("1969-12-31")', '1969'],
        ['DAY("1900-03-01")', '1'],
        ['YEAR(0)', '1970'],
        ['YEAR("soon")', '#VALUE!'],
        ['YEAR("")', ''],
        ['DATEDIFF("2024-01-31", "2024-03-01")', '30'],
        ['DATEDIFF("2024-03-01", "2024-01-31")', '-30'],
        ['DATEDIFF("2024-01-31", "2024-03-01", "month")', '1'],
        ['DATEDIFF("2024-01-31", "2024-02-29", "month")', '0'],
        ['DATEDIFF("2024-03-01", "2024-01-31", "MONTH")', '-1'],
        ['DATEDIFF("2020-02-29", "2024-02-28", "year")', '3'],
        ['DATEDIFF("2020-02-29", "2024-02-29", "year")', '4'],
        ['DATEDIFF("2024-01-01", "2024-01-20", "week")', '2'],
        ['DATEDIFF("2024-01-01T00:00:00Z", "2024-01-01T05:30:00Z", "hour")', '5'],
        ['DATEDIFF("2024-01-01", "2024-01-02", "fortnight")', '#VALUE!'],
        ['DATEDIFF("2024-01-01", "")', ''],
        // ISBLANK.
        ['ISBLANK("")', 'true', 'boolean'],
        ['ISBLANK(0)', 'false', 'boolean'],
        // The column's type decides what the result becomes.
        ['"abc"', '#VALUE!', 'number'],
        ['12.5', '12.5', 'text'],
        ['1 = 1', 'true', 'text'],
        ['2', 'true', 'boolean'],
        ['"2024-05-05"', '2024-05-05', 'date'],
        ['86400000 * 366', '1971-01-02', 'date'],
        ['"tomorrow"', '#VALUE!', 'date'],
      ];
      const columns: AeGridColumn[] = cases.map(([formula, , type], index) => ({
        id: `f${index}`,
        formula,
        ...(type ? { type } : {}),
      }));
      // A grid computes at most 64 calculated columns.
      const row: string[] = [];
      for (let from = 0; from < columns.length; from += 60) {
        const part = columns.slice(from, from + 60);
        const grid = await mount({ columns: part, data: [{ x: 1 }] }, { width: 800, height: 200 });
        expect(grid.formulaIssues).to.deep.equal([]);
        const [line] = await exported(
          grid,
          part.map((column) => column.id as string),
        );
        row.push(...line);
      }
      const actual = cases.map(([formula], index) => `${formula}  →  ${row[index]}`);
      const expected = cases.map(([formula, value]) => `${formula}  →  ${value}`);
      expect(actual).to.deep.equal(expected);
    });

    it('computes rows from other columns, with blanks, against a reference', async () => {
      const data = orders(400);
      const formulas: Array<
        [formula: string, reference: (row: Order) => unknown, type?: AeGridColumn['type']]
      > = [
        // A blank counts as 0 in arithmetic.
        [
          '[price] * [qty] * (1 - [discount])',
          (row) => n0(row.price) * n0(row.qty) * (1 - n0(row.discount)),
        ],
        ['[price] + [qty]', (row) => n0(row.price) + n0(row.qty)],
        ['[price] / [qty]', (row) => (n0(row.qty) === 0 ? '#DIV/0!' : n0(row.price) / n0(row.qty))],
        ['-[price] % 7', (row) => -n0(row.price) - 7 * Math.floor(-n0(row.price) / 7) || 0],
        ['ROUND([price] * 3)', (row) => Math.floor(n0(row.price) * 3 + 0.5)],
        // MIN and MAX skip blanks; nothing left gives 0.
        [
          'MIN([price], [qty], 100)',
          (row) => Math.min(row.price ?? Infinity, row.qty ?? Infinity, 100),
        ],
        ['MAX([discount], [qty])', (row) => Math.max(row.discount ?? 0, row.qty ?? 0)],
        ['COALESCE([discount], [qty], 0 - 1)', (row) => row.discount ?? row.qty ?? -1],
        ['IF([qty] > 3, "many", "few")', (row) => (n0(row.qty) > 3 ? 'many' : 'few'), 'text'],
        ['IF([paid], [price], 0)', (row) => (row.paid ? row.price : 0)],
        // A blank equals 0, the empty text and FALSE.
        ['[discount] = 0', (row) => n0(row.discount) === 0, 'boolean'],
        ['[name] = ""', (row) => row.name === null, 'boolean'],
        ['[paid] = FALSE', (row) => !row.paid, 'boolean'],
        ['ISBLANK([discount])', (row) => row.discount === null, 'boolean'],
        ['[paid] AND [qty] > 2', (row) => row.paid === true && n0(row.qty) > 2, 'boolean'],
        [
          'NOT [paid] OR [price] >= 100',
          (row) => row.paid !== true || n0(row.price) >= 100,
          'boolean',
        ],
        ['[name] = "ADA"', (row) => (row.name ?? '').toLowerCase() === 'ada', 'boolean'],
        ['[name] < "h"', (row) => (row.name ?? '').toLowerCase() < 'h', 'boolean'],
        // Text.
        ['LEN([name])', (row) => (row.name ?? '').length],
        ['UPPER([name])', (row) => (row.name ?? '').toUpperCase(), 'text'],
        [
          'CONCAT([name], "-", [qty], "-", [paid])',
          (row) => `${row.name ?? ''}-${row.qty ?? ''}-${row.paid ?? ''}`,
          'text',
        ],
        ['LEFT([name], 2)', (row) => (row.name ?? '').slice(0, 2), 'text'],
        ['RIGHT([name], 3)', (row) => (row.name ?? '').slice(-3), 'text'],
        ['MID([name], 2, 3)', (row) => (row.name ?? '').slice(1, 4), 'text'],
        // Text that is a number counts as one; other text is a wrong value.
        ['[name] * 2', (row) => (row.name === null ? 0 : row.name === '12' ? 24 : '#VALUE!')],
        // Dates are instants (milliseconds); a date-only value is midnight UTC.
        ['YEAR([placed])', (row) => (row.placed ? Number(row.placed.slice(0, 4)) : null)],
        ['MONTH([placed])', (row) => (row.placed ? Number(row.placed.slice(5, 7)) : null)],
        ['DAY([placed])', (row) => (row.placed ? Number(row.placed.slice(8, 10)) : null)],
        [
          'DATEDIFF([placed], "2025-01-01")',
          (row) =>
            row.placed
              ? Math.trunc((Date.parse('2025-01-01') - Date.parse(row.placed)) / day)
              : null,
        ],
        [
          '[placed] + 86400000',
          (row) =>
            new Date((row.placed ? Date.parse(row.placed) : 0) + day).toISOString().slice(0, 10),
          'date',
        ],
      ];
      const columns: AeGridColumn[] = [
        ...base,
        ...formulas.map(([formula, , type], index) => ({
          id: `f${index}`,
          formula,
          ...(type ? { type } : {}),
        })),
      ];
      const grid = await mount({ columns, data, rowId: 'id' });
      expect(grid.formulaIssues).to.deep.equal([]);
      const rows = await exported(
        grid,
        formulas.map((_, index) => `f${index}`),
      );
      expect(rows.length).to.equal(400);
      formulas.forEach(([formula, reference], index) => {
        const actual = rows.map((row) => row[index]);
        const expected = data.map((row) => written(reference(row)));
        expect(actual, formula).to.deep.equal(expected);
      });
      // Some of every kind of outcome was compared.
      const flat = rows.flat();
      expect(flat.includes('#DIV/0!') && flat.includes('#VALUE!') && flat.includes('')).to.equal(
        true,
      );
    });

    it('lets calculated columns read calculated columns', async () => {
      const data = orders(100);
      const grid = await mount({
        columns: [
          ...base,
          // Defined before what it reads: the order of the definitions does not matter.
          { id: 'label', type: 'text', formula: 'CONCAT([band], ":", [net])' },
          { id: 'net', formula: '[gross] - [gross] * [discount]' },
          { id: 'gross', formula: '[price] * [qty]' },
          { id: 'band', type: 'text', formula: 'IF([net] >= 500, "high", "low")' },
        ],
        data,
        rowId: 'id',
      });
      const rows = await exported(grid, ['gross', 'net', 'band', 'label']);
      const expected = data.map((row) => {
        const gross = n0(row.price) * n0(row.qty);
        const net = gross - gross * n0(row.discount);
        const band = net >= 500 ? 'high' : 'low';
        return [String(gross), String(net), band, `${band}:${net}`];
      });
      expect(rows).to.deep.equal(expected);
    });
  });

  describe('issues', () => {
    const issueOf = (grid: AeGrid, id: string) =>
      grid.formulaIssues.find((issue) => issue.columnId === id) as AeGridFormulaIssue;

    it('reports formulas that cannot be computed and shows a marker in their cells', async () => {
      const chain: AeGridColumn[] = [{ id: 'd0', formula: '[price] + 1' }];
      for (let i = 1; i <= 17; i++) chain.push({ id: `d${i}`, formula: `[d${i - 1}] + 1` });
      const columns: AeGridColumn[] = [
        ...base,
        { id: 'ok', formula: '[price] * 2' },
        { id: 'syntax', formula: '[price] * (2 +' },
        { id: 'stray', formula: '[price] 2' },
        { id: 'empty', formula: '[] + 1' },
        { id: 'char', formula: '[price] # 2' },
        { id: 'unknownColumn', formula: '[nope] + 1' },
        { id: 'unknownFunction', formula: 'SQRT([price])' },
        { id: 'bareWord', formula: 'price * 2' },
        { id: 'arguments', formula: 'ROUND()' },
        { id: 'tooMany', formula: 'IF(1, 2, 3, 4)' },
        { id: 'tooLong', formula: `1 + ${'1'.repeat(1000)}` },
        { id: 'tooComplex', formula: Array(400).fill('1').join('+') },
        { id: 'tooNested', formula: `${'('.repeat(100)}1${')'.repeat(100)}` },
        { id: 'self', formula: '[self] + 1' },
        { id: 'loopA', formula: '[loopB] + 1' },
        { id: 'loopB', formula: '[loopC] + 1' },
        { id: 'loopC', formula: '[loopA] + 1' },
        { id: 'afterLoop', formula: '[loopA] * 2' },
        { id: 'afterSyntax', formula: '[syntax] * 2' },
        // Names that exist on every object are not columns or functions.
        { id: 'proto', formula: '[__proto__] + 1' },
        { id: 'ctor', formula: '[constructor] + 1' },
        { id: 'ctorCall', formula: 'constructor(1)' },
        { id: 'toStringCall', formula: 'toString(1)' },
        { id: 'hasOwn', formula: 'hasOwnProperty("x")' },
        ...chain,
      ];
      const grid = await mount({ columns, data: orders(20), rowId: 'id' });
      const codes: Record<string, string> = {};
      for (const issue of grid.formulaIssues) codes[issue.columnId] = issue.code;
      expect(codes).to.deep.equal({
        syntax: 'syntax',
        stray: 'syntax',
        empty: 'syntax',
        char: 'syntax',
        unknownColumn: 'unknown-column',
        unknownFunction: 'unknown-function',
        bareWord: 'unknown-function',
        arguments: 'arguments',
        tooMany: 'arguments',
        tooLong: 'too-long',
        tooComplex: 'too-complex',
        tooNested: 'too-complex',
        self: 'cycle',
        loopA: 'cycle',
        loopB: 'cycle',
        loopC: 'cycle',
        afterLoop: 'depends-on-error',
        afterSyntax: 'depends-on-error',
        proto: 'unknown-column',
        ctor: 'unknown-column',
        ctorCall: 'unknown-function',
        toStringCall: 'unknown-function',
        hasOwn: 'unknown-function',
        d16: 'too-deep',
        d17: 'depends-on-error',
      });
      expect(issueOf(grid, 'syntax')).to.deep.equal({
        columnId: 'syntax',
        code: 'syntax',
        message: 'The formula cannot be read',
        position: 15,
      });
      expect(issueOf(grid, 'stray').position).to.equal(9);
      expect(issueOf(grid, 'unknownColumn').message).to.equal(
        'The formula refers to the unknown column "nope"',
      );
      expect(issueOf(grid, 'unknownFunction').message).to.equal(
        'The formula uses the unknown function "SQRT"',
      );
      expect(issueOf(grid, 'arguments').message).to.equal('Wrong number of arguments for ROUND');
      const ids = [
        'ok',
        'syntax',
        'unknownColumn',
        'unknownFunction',
        'arguments',
        'tooLong',
        'self',
        'loopB',
        'afterLoop',
        'd15',
        'd16',
        'd17',
      ];
      const rows = await exported(grid, ids);
      const price = orders(20)[0].price ?? 0;
      expect(rows[0]).to.deep.equal([
        String(price * 2),
        '#ERROR',
        '#REF!',
        '#NAME?',
        '#ERROR',
        '#ERROR',
        '#CYCLE!',
        '#CYCLE!',
        '#REF!',
        String(price + 16),
        '#ERROR',
        '#REF!',
      ]);
      expect(rows.every((row) => row[1] === '#ERROR')).to.equal(true);
    });

    it('fires ae-grid-formula-issues when the list changes', async () => {
      const grid = await mount({ columns: base, data: orders(20), rowId: 'id' });
      expect(grid.formulaIssues).to.deep.equal([]);
      const first = nextEvent<{ issues: AeGridFormulaIssue[] }>(grid, 'ae-grid-formula-issues');
      grid.columns = [...base, { id: 'total', formula: '[price] *' }];
      const issues = (await first).detail.issues;
      expect(issues.map((issue) => [issue.columnId, issue.code, issue.position])).to.deep.equal([
        ['total', 'syntax', 10],
      ]);
      expect(issues).to.deep.equal(grid.formulaIssues);
      await grid.whenIdle();
      let fired = 0;
      grid.addEventListener('ae-grid-formula-issues', () => fired++);
      // The same definitions again: nothing changed.
      grid.columns = [...base, { id: 'total', formula: '[price] *' }];
      await grid.whenIdle();
      expect(fired).to.equal(0);
      const fixed = nextEvent<{ issues: AeGridFormulaIssue[] }>(grid, 'ae-grid-formula-issues');
      grid.columns = [...base, { id: 'total', formula: '[price] * 2' }];
      expect((await fixed).detail.issues).to.deep.equal([]);
      await grid.whenIdle();
      const rows = await exported(grid, ['total']);
      expect(rows[1]).to.deep.equal([written((orders(20)[1].price ?? 0) * 2)]);
    });

    it('ignores a formula that is not text, and never evaluates code', async () => {
      const marker = '__aeGridFormulaRan';
      const seen = await warnings(async () => {
        const grid = await mount({
          columns: [
            ...base,
            { id: 'a', formula: 7 },
            { id: 'b', formula: { toString: () => '1 + 1' } },
            { id: 'c', formula: '   ' },
            { id: 'd', formula: ['1 + 1'] },
            { id: 'e', formula: `globalThis.${marker} = 1` },
            { id: 'f', formula: `constructor.constructor("globalThis.${marker} = 1")()` },
            { id: 'g', formula: `[price]; globalThis.${marker} = 1` },
          ] as never,
          data: orders(5),
          rowId: 'id',
        });
        expect(grid.formulaIssues.map((issue) => issue.columnId)).to.deep.equal(['e', 'f', 'g']);
        const rows = await exported(grid, ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
        expect(rows[0]).to.deep.equal(['', '', '', '', '#NAME?', '#NAME?', '#ERROR']);
      });
      expect(seen.length).to.be.greaterThan(0);
      expect(marker in globalThis).to.equal(false);
    });
  });

  describe('like any other column', () => {
    const data = orders(400);
    const net = (row: Order) => n0(row.price) * n0(row.qty) * (1 - n0(row.discount));
    const band = (row: Order) => (net(row) >= 500 ? 'high' : net(row) > 0 ? 'low' : 'none');
    const columns: AeGridColumn[] = [
      ...base,
      { id: 'net', header: 'Net', formula: '[price] * [qty] * (1 - [discount])', aggregate: 'sum' },
      {
        id: 'band',
        header: 'Band',
        type: 'text',
        formula: 'IF([net] >= 500, "high", IF([net] > 0, "low", "none"))',
      },
    ];
    const index = (row: Order) => Number(row.id.slice(1));

    it('sorts, filters and is found by the quick filter', async () => {
      const grid = await mount({ columns, data, rowId: 'id' });
      grid.sort = [
        { column: 'net', direction: 'desc' },
        { column: 'id', direction: 'asc' },
      ];
      await grid.whenIdle();
      const sorted = [...data].sort((a, b) => net(b) - net(a) || index(a) - index(b));
      expect(rowIds(grid)).to.deep.equal(sorted.map((row) => row.id));
      grid.filters = {
        net: { kind: 'number', op: 'between', value: 100, valueTo: 600 },
        band: { kind: 'set', values: ['high'] },
      };
      await grid.whenIdle();
      const kept = sorted.filter(
        (row) => net(row) >= 100 && net(row) <= 600 && band(row) === 'high',
      );
      expect(kept.length).to.be.greaterThan(3);
      expect(rowIds(grid)).to.deep.equal(kept.map((row) => row.id));
      // The quick filter finds the text of calculated cells.
      grid.filters = {};
      grid.sort = [];
      grid.quickFilter = 'none';
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        data.filter((row) => band(row) === 'none').map((row) => row.id),
      );
      // The advanced filter too.
      grid.quickFilter = '';
      grid.advancedFilter = {
        op: 'or',
        conditions: [
          { column: 'net', kind: 'number', op: 'gt', value: 900 },
          { column: 'band', kind: 'text', op: 'equals', value: 'NONE' },
        ],
      };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        data.filter((row) => net(row) > 900 || band(row) === 'none').map((row) => row.id),
      );
      // The view carries it like any column.
      grid.sort = [{ column: 'band', direction: 'asc' }];
      await grid.whenIdle();
      const saved = JSON.parse(JSON.stringify(grid.view));
      const other = await mount({ columns, data, rowId: 'id', view: saved });
      expect(rowIds(other)).to.deep.equal(rowIds(grid));
      expect(JSON.parse(JSON.stringify(other.view))).to.deep.equal(saved);
    });

    it('groups and aggregates', async () => {
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        group: [{ column: 'band' }],
        grandTotal: true,
      });
      const sums: Record<string, number> = { high: 0, low: 0, none: 0 };
      const counts: Record<string, number> = { high: 0, low: 0, none: 0 };
      for (const row of data) {
        // Multiples of 1/32 this small add up exactly in any order.
        sums[band(row)] += net(row);
        counts[band(row)]++;
      }
      const seen: Record<string, [number, number]> = {};
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i) as unknown as {
          kind?: string;
          count: number;
          aggregates: Record<string, number>;
          group?: { key: string; count: number; aggregates: Record<string, number> };
        };
        if (info.kind === 'group' && info.group) {
          seen[info.group.key] = [info.group.count, info.group.aggregates.net];
        } else if (info.kind === 'total') seen.total = [info.count, info.aggregates.net];
      }
      expect(seen).to.deep.equal({
        high: [counts.high, sums.high],
        low: [counts.low, sums.low],
        none: [counts.none, sums.none],
        total: [400, sums.high + sums.low + sums.none],
      });
      // Assigning the same definitions again (as the Values zone of the side bar does) keeps the results.
      let issues = 0;
      grid.addEventListener('ae-grid-formula-issues', () => issues++);
      grid.columns = columns.map((column) =>
        column.id === 'net' ? { ...column, aggregate: 'max' as const } : { ...column },
      );
      await grid.whenIdle();
      expect(issues).to.equal(0);
      const first = grid.getRow(0) as unknown as {
        group: { key: string; aggregates: { net: number } };
      };
      expect(first.group.aggregates.net).to.equal(
        Math.max(...data.filter((row) => band(row) === first.group.key).map(net)),
      );
    });

    it('guards text results in copies and exports, and leaves numbers alone', async () => {
      const rows = [
        { id: 'a', sign: '=', n: -5 },
        { id: 'b', sign: '+', n: 2 },
        { id: 'c', sign: '-', n: 0 },
        { id: 'd', sign: '@', n: null },
        { id: 'e', sign: 'x', n: 7 },
      ];
      const grid = await mount({
        columns: [
          { id: 'id' },
          { id: 'sign' },
          { id: 'n', type: 'number' },
          { id: 'made', type: 'text', formula: 'CONCAT([sign], "1+1")' },
          { id: 'pick', type: 'text', formula: 'IF([n] < 0, "-cmd", LEFT("@x", 1))' },
          { id: 'num', formula: '[n] * 3' },
          { id: 'err', formula: '1 / [n]' },
        ],
        data: rows,
        rowId: 'id',
      });
      const ids = ['sign', 'made', 'pick', 'num', 'err'];
      const guarded = [
        ["'=", "'=1+1", "'-cmd", '-15', '-0.2'],
        ["'+", "'+1+1", "'@", '6', '0.5'],
        ["'-", "'-1+1", "'@", '0', '#DIV/0!'],
        ["'@", "'@1+1", "'@", '0', '#DIV/0!'],
        ['x', 'x1+1', "'@", '21', String(1 / 7)],
      ];
      const plain = guarded.map((line) => line.map((field) => field.replace(/^'/, '')));
      // CSV guards by default.
      const csv = async (options: Record<string, unknown>) =>
        (
          await (
            await grid.exportCsv({
              columns: ids,
              headers: false,
              delimiter: '\t',
              ...options,
            } as never)
          ).text()
        )
          .split('\r\n')
          .slice(0, -1)
          .map((line) => line.split('\t'));
      expect(await csv({})).to.deep.equal(guarded);
      expect(await csv({ guardFormulas: false })).to.deep.equal(plain);
      // A copy guards when asked, in both flavours.
      grid.ranges = [{ startRow: 0, endRow: 4, startColumn: 'sign', endColumn: 'err' }];
      const clipboard = fakeClipboard();
      try {
        const copied = await grid.copy({ values: 'raw', guardFormulas: true });
        expect(
          copied.text.split('\n').map((line) => line.split('\t').filter((_, i) => i !== 1)),
        ).to.deep.equal(guarded);
        const cells = [
          ...new DOMParser()
            .parseFromString(clipboard.written.html ?? '', 'text/html')
            .querySelectorAll('tr'),
        ].map((tr) =>
          [...tr.querySelectorAll('td')]
            .map((td) => td.textContent ?? '')
            .filter((_, i) => i !== 1),
        );
        expect(cells).to.deep.equal(guarded);
        const open = await grid.copy({ values: 'raw' });
        expect(open.text.split('\n')[0].split('\t')[2]).to.equal('=1+1');
      } finally {
        clipboard.restore();
      }
    });
  });

  describe('edits', () => {
    const net = (row: Order) => n0(row.price) * n0(row.qty) * (1 - n0(row.discount));
    const columns: AeGridColumn[] = [
      { id: 'id', header: 'ID', width: 80 },
      { id: 'price', header: 'Price', type: 'number', width: 90, editable: true },
      { id: 'qty', header: 'Qty', type: 'number', width: 70, editable: true },
      { id: 'discount', header: 'Discount', type: 'number', width: 90 },
      { id: 'name', header: 'Name', width: 100 },
      { id: 'net', header: 'Net', formula: '[price] * [qty] * (1 - [discount])', aggregate: 'sum' },
      { id: 'double', header: 'Double', formula: '[net] * 2', aggregate: 'max' },
      { id: 'tag', header: 'Tag', type: 'text', formula: 'CONCAT([name], "/", [double])' },
    ];

    /** Count, sum of net and max of double of every group, and of the total row. */
    function summary(grid: AeGrid): Record<string, [number, number, number]> {
      const out: Record<string, [number, number, number]> = {};
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i) as unknown as {
          kind?: string;
          count: number;
          aggregates: Record<string, number>;
          group?: { text: string; count: number; aggregates: Record<string, number> };
        };
        if (info.kind === 'group' && info.group) {
          out[info.group.text] = [
            info.group.count,
            info.group.aggregates.net,
            info.group.aggregates.double,
          ];
        } else if (info.kind === 'total') {
          out.total = [info.count, info.aggregates.net, info.aggregates.double];
        }
      }
      return out;
    }

    function expectedSummary(data: Order[]): Record<string, [number, number, number]> {
      const out: Record<string, [number, number, number]> = { total: [0, 0, -Infinity] };
      for (const row of data) {
        for (const key of [row.name ?? '(Blanks)', 'total']) {
          const entry = (out[key] ??= [0, 0, -Infinity]);
          entry[0]++;
          entry[1] += net(row);
          entry[2] = Math.max(entry[2], net(row) * 2);
        }
      }
      return out;
    }

    it('follows an edited input into the cell, its dependents, the group aggregates and the total', async () => {
      const data = orders(300);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        editMode: 'apply',
        group: [{ column: 'name' }],
        grandTotal: true,
      });
      const blank = (
        summary(grid)['(Blanks)'] ? '(Blanks)' : Object.keys(summary(grid))[0]
      ) as string;
      expect(blank).to.be.a('string');
      const reference = () => {
        const expected = expectedSummary(data);
        const shown = summary(grid);
        // The grid names the group of blank names in its own words; compare by content.
        const names = Object.keys(shown).filter((key) => !(key in expected));
        expect(names.length).to.be.at.most(1);
        if (names.length === 1) {
          expected[names[0]] = expected['(Blanks)'];
          delete expected['(Blanks)'];
        }
        expect(shown).to.deep.equal(expected);
      };
      reference();
      const row = data[7];
      expect(grid.applyEdits([{ rowId: row.id, columnId: 'price', value: 4000 }])).to.deep.equal({
        applied: 1,
        rejected: [],
      });
      await grid.whenIdle();
      expect(row.price).to.equal(4000);
      reference();
      // Several rows and columns at once.
      const qtyBefore = data[7].qty;
      grid.applyEdits([
        { rowId: data[1].id, columnId: 'qty', value: 3 },
        { rowId: data[2].id, columnId: 'qty', value: null },
        { rowId: data[3].id, columnId: 'price', value: 0.125 },
        { rowId: data[7].id, columnId: 'qty', value: n0(qtyBefore) + 1 },
      ]);
      await grid.whenIdle();
      expect(data[7].qty).to.equal(n0(qtyBefore) + 1);
      reference();
      grid.group = [];
      grid.grandTotal = false;
      await grid.whenIdle();
      const rows = await exported(grid, ['net', 'double', 'tag']);
      expect(rows).to.deep.equal(
        data.map((entry) => [
          String(net(entry)),
          String(net(entry) * 2),
          `${entry.name ?? ''}/${net(entry) * 2}`,
        ]),
      );
      // Undo and redo are followed too.
      expect(grid.undo()).to.equal(true);
      await grid.whenIdle();
      expect(data[7].qty).to.equal(qtyBefore);
      expect((await exported(grid, ['net'])).map((line) => line[0])).to.deep.equal(
        data.map((entry) => String(net(entry))),
      );
      expect(grid.redo()).to.equal(true);
      await grid.whenIdle();
      expect((await exported(grid, ['double'])).map((line) => line[0])).to.deep.equal(
        data.map((entry) => String(net(entry) * 2)),
      );
    });

    it('moves an edited row when the view is sorted or filtered by a calculated column', async () => {
      const data = orders(120);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        editMode: 'apply',
        sort: [
          { column: 'net', direction: 'desc' },
          { column: 'id', direction: 'asc' },
        ],
      });
      const order = () =>
        [...data]
          .sort((a, b) => net(b) - net(a) || Number(a.id.slice(1)) - Number(b.id.slice(1)))
          .map((row) => row.id);
      expect(rowIds(grid)).to.deep.equal(order());
      const last = grid.getRow(grid.rowCount - 1)?.rowId as string;
      grid.applyEdits([
        { rowId: last, columnId: 'price', value: 99999 },
        { rowId: last, columnId: 'qty', value: 6 },
      ]);
      await grid.whenIdle();
      expect(grid.getRow(0)?.rowId).to.equal(last);
      expect(rowIds(grid)).to.deep.equal(order());
      grid.filters = { double: { kind: 'number', op: 'gt', value: 100000 } };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal([last]);
      grid.applyEdits([{ rowId: last, columnId: 'qty', value: 0 }]);
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(0);
    });

    it('shows a typed value in the calculated cells of the row', async () => {
      const data = orders(40);
      const grid = await mount({ columns, data, rowId: 'id', editMode: 'apply' });
      expect(grid.startEditing(3, 'qty')).to.equal(true);
      const input = root(grid).querySelector(
        '[part="editor"] [part="editor-input"]',
      ) as HTMLInputElement;
      input.value = '5';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      await grid.whenIdle();
      expect(data[3].qty).to.equal(5);
      const shown = (grid.getCellElement(3, 'tag') as HTMLElement).textContent;
      expect(shown).to.equal(`${data[3].name ?? ''}/${net(data[3]) * 2}`);
      // A calculated cell cannot be edited or written.
      expect(grid.startEditing(3, 'net')).to.equal(false);
      const result = grid.applyEdits([{ rowId: data[3].id, columnId: 'net', value: 1 }]);
      expect(result.applied).to.equal(0);
      expect(result.rejected.length).to.equal(1);
      expect((await exported(grid, ['net']))[3]).to.deep.equal([String(net(data[3]))]);
    });

    it('stops computing when an input gets an integer beyond 2^53', async () => {
      const data = orders(30);
      const grid = await mount({ columns, data, rowId: 'id', editMode: 'apply' });
      expect(grid.formulaIssues).to.deep.equal([]);
      const changed = nextEvent<{ issues: AeGridFormulaIssue[] }>(grid, 'ae-grid-formula-issues');
      grid.applyEdits([{ rowId: data[0].id, columnId: 'price', value: 12345678901234567890n }]);
      const issues = (await changed).detail.issues;
      expect(issues.map((issue) => [issue.columnId, issue.code])).to.deep.equal([
        ['net', 'big-integer'],
        ['double', 'depends-on-error'],
        ['tag', 'depends-on-error'],
      ]);
      await grid.whenIdle();
      const rows = await exported(grid, ['net', 'double', 'tag']);
      expect(rows.every((row) => row.join() === '#NUM!,#REF!,#REF!')).to.equal(true);
    });

    it('rejects big integers in the data from the start', async () => {
      const grid = await mount({
        columns: [
          { id: 'n', type: 'number' },
          { id: 'twice', formula: '[n] * 2' },
        ],
        data: [{ n: 1 }, { n: 9007199254740993n }, { n: '12345678901234567890' }],
      });
      expect(grid.formulaIssues.map((issue) => issue.code)).to.deep.equal(['big-integer']);
      expect(grid.formulaIssues[0].message).to.equal(
        'The formula reads a column with integers beyond 2^53',
      );
      expect((await exported(grid, ['twice'])).flat()).to.deep.equal(['#NUM!', '#NUM!', '#NUM!']);
      expect(
        (grid.getCellElement(0, 'twice') as HTMLElement).getAttribute('aria-description'),
      ).to.equal('The formula reads a column with integers beyond 2^53');
    });

    it('keeps working after the grid was removed and inserted again', async () => {
      const data = orders(60);
      const grid = await mount({
        columns,
        data,
        rowId: 'id',
        editMode: 'apply',
        group: [{ column: 'name' }],
        grandTotal: true,
      });
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      parent.append(grid);
      await grid.whenIdle();
      const counts: Record<string, number> = {};
      for (const name of ['ae-grid-cell-edit', 'ae-grid-formula-issues', 'ae-grid-render']) {
        counts[name] = 0;
        grid.addEventListener(name, () => counts[name]++);
      }
      const total = () =>
        (grid.getRow(grid.rowCount - 1) as unknown as { aggregates: Record<string, number> })
          .aggregates;
      grid.expandAll();
      await grid.whenIdle();
      // A real edit: the editor on a price cell.
      let at = -1;
      for (let i = 0; i < grid.rowCount && at < 0; i++) if (grid.getRowKind(i) === 'data') at = i;
      const id = grid.getRow(at)?.rowId as string;
      const row = data.find((entry) => entry.id === id) as Order;
      expect(grid.startEditing(at, 'price')).to.equal(true);
      const input = root(grid).querySelector(
        '[part="editor"] [part="editor-input"]',
      ) as HTMLInputElement;
      input.value = '2048';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      await grid.whenIdle();
      expect(row.price).to.equal(2048);
      expect(counts['ae-grid-cell-edit']).to.equal(1);
      expect(counts['ae-grid-formula-issues']).to.equal(0);
      const sum = data.reduce((all, entry) => all + net(entry), 0);
      expect(total().net).to.equal(sum);
      expect(total().double).to.equal(Math.max(...data.map((entry) => net(entry) * 2)));
      const where = grid.indexOfRow(id);
      expect(
        (grid.getCellElement(where, 'net') as HTMLElement).textContent?.replace(/[^\d.]/g, ''),
      ).to.equal(String(net(row)));
      // The group of the row has the new sum.
      const groupSum = data
        .filter((entry) => entry.name === row.name)
        .reduce((all, entry) => all + net(entry), 0);
      let found = false;
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i) as unknown as {
          kind?: string;
          group?: { key: unknown; aggregates: { net: number } };
        };
        if (info.kind === 'group' && info.group && info.group.key === row.name) {
          expect(info.group.aggregates.net).to.equal(groupSum);
          found = true;
        }
      }
      expect(found).to.equal(true);
    });
  });

  describe('text read as a number', () => {
    const shown = (grid: AeGrid, row: number, id: string) =>
      (grid.getCellElement(row, id) as HTMLElement).textContent;

    it('reads the same texts as numbers as before', async () => {
      const texts = [
        '12.',
        '.5',
        '1e3',
        '1.e3',
        '+7',
        '1.5E-2',
        ' 4 ',
        '1.2.3',
        'e3',
        '.',
        '1e',
        '1 2',
      ];
      const grid = await mount({
        columns: [{ id: 't' }, { id: 'n', formula: '[t] + 1' }],
        data: texts.map((t) => ({ t })),
      });
      expect(texts.map((_, index) => shown(grid, index, 'n'))).to.deep.equal([
        '13',
        '1.5',
        '1001',
        '1001',
        '8',
        '1.015',
        '5',
        '#VALUE!',
        '#VALUE!',
        '#VALUE!',
        '#VALUE!',
        '#VALUE!',
      ]);
    });

    it('gives up on a long run of digits that is not a number in one pass', async () => {
      // Thirty thousand digits and a letter, read forty times in each of forty rows: trying
      // every way to split the digits would take minutes.
      const digits = '7'.repeat(2000);
      const grid = await mount({
        columns: [
          { id: 'a' },
          { id: 'long', type: 'text', formula: `CONCAT(${Array(15).fill('[a]').join(',')}, "x")` },
          { id: 'sum', formula: Array(40).fill('[long]').join('+') },
        ],
        data: Array.from({ length: 40 }, () => ({ a: digits })),
      });
      expect(shown(grid, 0, 'sum')).to.equal('#VALUE!');
      expect(shown(grid, 5, 'sum')).to.equal('#VALUE!');
    });
  });

  describe('large data', () => {
    it('computes above the Worker threshold from row objects and agrees with the reference', async function () {
      this.timeout(120000);
      const data = orders(60_000);
      const net = (row: Order) => n0(row.price) * n0(row.qty) * (1 - n0(row.discount));
      let grid!: AeGrid;
      const seen = await warnings(async () => {
        grid = await mount({
          columns: [
            ...base,
            { id: 'net', formula: '[price] * [qty] * (1 - [discount])', aggregate: 'sum' },
            { id: 'tag', type: 'text', formula: 'CONCAT(UPPER([name]), ":", [net])' },
            { id: 'ratio', formula: '[price] / [qty]' },
          ],
          data,
          rowId: 'id',
          editMode: 'apply',
        });
        const rows = await exported(grid, ['net', 'tag', 'ratio']);
        expect(rows.length).to.equal(60_000);
        for (const i of [0, 1, 2, 77, 30_000, 59_998, 59_999]) {
          const row = data[i];
          expect(rows[i], String(i)).to.deep.equal([
            String(net(row)),
            `${(row.name ?? '').toUpperCase()}:${net(row)}`,
            n0(row.qty) === 0 ? '#DIV/0!' : String(n0(row.price) / n0(row.qty)),
          ]);
        }
        let wrong = 0;
        for (let i = 0; i < data.length; i++) if (rows[i][0] !== String(net(data[i]))) wrong++;
        expect(wrong).to.equal(0);
        // Sorted and filtered by the calculated columns, in the Worker.
        grid.sort = [
          { column: 'net', direction: 'desc' },
          { column: 'id', direction: 'asc' },
        ];
        grid.filters = { tag: { kind: 'text', op: 'startsWith', value: 'ada:' } };
        await grid.whenIdle();
        const expected = data
          .filter((row) => (row.name ?? '').toUpperCase() === 'ADA')
          .sort((a, b) => net(b) - net(a) || Number(a.id.slice(1)) - Number(b.id.slice(1)))
          .map((row) => row.id);
        expect(grid.rowCount).to.equal(expected.length);
        expect(rowIds(grid, 0, 200)).to.deep.equal(expected.slice(0, 200));
        expect(rowIds(grid, expected.length - 200)).to.deep.equal(expected.slice(-200));
        // An edit moves its row.
        const last = expected[expected.length - 1];
        grid.applyEdits([
          { rowId: last, columnId: 'price', value: 1_000_000 },
          { rowId: last, columnId: 'qty', value: 6 },
          { rowId: last, columnId: 'discount', value: 0 },
        ]);
        await grid.whenIdle();
        expect(grid.getRow(0)?.rowId).to.equal(last);
        expect((await exportedRange(grid, 'net', 0, 0))[0]).to.equal('6000000');
      });
      expect(seen).to.deep.equal([]);
    });

    it('shows only the last data and formulas when they change while computing', async function () {
      this.timeout(120000);
      const first = orders(60_000);
      const second = orders(60_000).map((row, i) => ({ ...row, price: i % 50, qty: (i % 9) + 1 }));
      const third = orders(60_000).map((row, i) => ({ ...row, price: (i % 31) / 2, qty: i % 5 }));
      const columns = (formula: string): AeGridColumn[] => [
        ...base,
        { id: 'net', formula, aggregate: 'sum' },
        { id: 'tag', type: 'text', formula: 'CONCAT([name], ":", [net])' },
      ];
      const column = async (grid: AeGrid, id: string) =>
        (await exported(grid, [id])).map((line) => line[0]);
      let grid!: AeGrid;
      const seen = await warnings(async () => {
        grid = await mount({ columns: columns('[price] * [qty]'), data: first, rowId: 'id' });
        // New data, and at once new formulas: neither the old data nor the old formula shows.
        grid.data = second;
        grid.columns = columns('[price] + [qty] * 2');
        await grid.whenIdle();
        expect(await column(grid, 'net')).to.deep.equal(
          second.map((row) => String(row.price + row.qty * 2)),
        );
        expect(await column(grid, 'tag')).to.deep.equal(
          second.map((row) => `${row.name ?? ''}:${row.price + row.qty * 2}`),
        );
        // Taken out of the document and put back while the columns are computed.
        const parent = grid.parentElement as HTMLElement;
        let issues = 0;
        grid.addEventListener('ae-grid-formula-issues', () => issues++);
        grid.data = third;
        grid.remove();
        parent.append(grid);
        const settled = await Promise.race([
          grid.whenIdle().then(() => 'idle'),
          new Promise<string>((resolve) => setTimeout(() => resolve('timeout'), 60_000)),
        ]);
        expect(settled).to.equal('idle');
        expect(await column(grid, 'net')).to.deep.equal(
          third.map((row) => String(row.price + row.qty * 2)),
        );
        // And once more while detached.
        grid.remove();
        grid.data = first;
        grid.columns = columns('[price] * [qty]');
        parent.append(grid);
        await grid.whenIdle();
        expect(await column(grid, 'net')).to.deep.equal(
          first.map((row) => String(n0(row.price) * n0(row.qty))),
        );
        expect(issues).to.equal(0);
      });
      expect(seen).to.deep.equal([]);
    });

    it('follows an edit into group aggregates and the grand total above the Worker threshold', async function () {
      this.timeout(120000);
      const data = orders(60_000);
      const net = (row: Order) => n0(row.price) * n0(row.qty) * (1 - n0(row.discount));
      let grid!: AeGrid;
      const sums = () => {
        // Multiples of 1/32: the sums are exact whatever the order of addition.
        const out = new Map<string | null, number>();
        let all = 0;
        for (const row of data) {
          out.set(row.name, (out.get(row.name) ?? 0) + net(row));
          all += net(row);
        }
        return { out, all };
      };
      const shown = () => {
        const out = new Map<string | null, number>();
        let all = NaN;
        for (let i = 0; i < grid.rowCount; i++) {
          const info = grid.getRow(i) as unknown as {
            kind?: string;
            aggregates: { net: number };
            group?: { key: string | null; aggregates: { net: number } };
          };
          if (info.kind === 'group' && info.group)
            out.set(info.group.key, info.group.aggregates.net);
          else if (info.kind === 'total') all = info.aggregates.net;
        }
        return { out, all };
      };
      const same = () => {
        const expected = sums();
        const actual = shown();
        expect(actual.all).to.equal(expected.all);
        expect(actual.out.size).to.equal(expected.out.size);
        for (const [key, sum] of expected.out)
          expect(actual.out.get(key), String(key)).to.equal(sum);
      };
      const seen = await warnings(async () => {
        grid = await mount({
          columns: [
            ...base.map((column) =>
              column.id === 'price' || column.id === 'qty' ? { ...column, editable: true } : column,
            ),
            { id: 'net', formula: '[price] * [qty] * (1 - [discount])', aggregate: 'sum' },
            { id: 'double', formula: '[net] * 2', aggregate: 'max' },
          ],
          data,
          rowId: 'id',
          editMode: 'apply',
          group: [{ column: 'name' }],
          grandTotal: true,
        });
        same();
        grid.applyEdits([
          { rowId: data[5].id, columnId: 'price', value: 123456 },
          { rowId: data[5].id, columnId: 'qty', value: 4 },
          { rowId: data[40_000].id, columnId: 'qty', value: null },
          { rowId: data[59_999].id, columnId: 'price', value: 0.25 },
        ]);
        await grid.whenIdle();
        expect(data[5].price).to.equal(123456);
        same();
        const total = grid.getRow(grid.rowCount - 1) as unknown as {
          aggregates: { double: number };
        };
        expect(total.aggregates.double).to.equal(Math.max(...data.map((row) => net(row) * 2)));
        expect(grid.undo()).to.equal(true);
        await grid.whenIdle();
        same();
      });
      expect(seen).to.deep.equal([]);
    });

    it('computes three calculated columns over a million rows off the main thread', async function () {
      this.timeout(240000);
      const n = 1_000_000;
      const price = new Float64Array(n);
      const qty = new Float64Array(n);
      const discount = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const h = (Math.imul(i + 1, 2654435761) >>> 0) % 100000;
        price[i] = h % 13 === 0 ? NaN : h % 1000;
        qty[i] = h % 7;
        discount[i] = (h % 4) / 8;
      }
      const total = (i: number) => (price[i] === price[i] ? price[i] : 0) * qty[i];
      const net = (i: number) => total(i) - total(i) * discount[i];
      const band = (i: number) => (net(i) >= 3000 ? 'high' : 'low');
      let grid!: AeGrid;
      const seen = await warnings(async () => {
        grid = await mount({
          columns: [
            { id: 'price', type: 'number', width: 90 },
            { id: 'qty', type: 'number', width: 70 },
            { id: 'discount', type: 'number', width: 90 },
            { id: 'total', formula: '[price] * [qty]', aggregate: 'sum' },
            { id: 'net', formula: '[total] - [total] * [discount]' },
            { id: 'band', type: 'text', formula: 'IF([net] >= 3000, "high", "low")' },
          ],
          data: { columns: { price: new Float64Array(n).fill(3), qty, discount }, rowCount: n },
        });
        expect(grid.formulaIssues).to.deep.equal([]);
        expect((await exportedRange(grid, 'total', n - 2, n - 1)).join()).to.equal(
          [3 * qty[n - 2], 3 * qty[n - 1]].join(),
        );
        // Assigned twice in a row with different values: only the last assignment is shown, and
        // while its columns are computed the page keeps running timers.
        grid.data = { columns: { price: new Float64Array(n).fill(7), qty, discount }, rowCount: n };
        grid.data = { columns: { price, qty, discount }, rowCount: n };
        let ticksWhileBusy = 0;
        const timer = setInterval(() => {
          if (grid.hasAttribute('aria-busy')) ticksWhileBusy++;
        }, 4);
        await grid.whenIdle();
        clearInterval(timer);
        expect(ticksWhileBusy).to.be.greaterThan(0);
        for (const [from, to] of [
          [0, 299],
          [500_000, 500_299],
          [n - 300, n - 1],
        ]) {
          const totals = await exportedRange(grid, 'total', from, to);
          const nets = await exportedRange(grid, 'net', from, to);
          const bands = await exportedRange(grid, 'band', from, to);
          for (let i = from; i <= to; i++) {
            expect(totals[i - from], `total ${i}`).to.equal(String(total(i)));
            expect(nets[i - from], `net ${i}`).to.equal(String(net(i)));
            expect(bands[i - from], `band ${i}`).to.equal(band(i));
          }
        }
        // Filter, sort, group and aggregate on calculated columns against the reference.
        grid.filters = { band: { kind: 'set', values: ['high'] } };
        grid.sort = [{ column: 'net', direction: 'desc' }];
        await grid.whenIdle();
        const high: number[] = [];
        for (let i = 0; i < n; i++) if (band(i) === 'high') high.push(i);
        expect(grid.filteredRowCount).to.equal(high.length);
        high.sort((a, b) => net(b) - net(a) || a - b);
        const top = rowIds(grid, 0, 300) as number[];
        expect(top.map(net)).to.deep.equal(high.slice(0, 300).map(net));
        const bottom = rowIds(grid, high.length - 300) as number[];
        expect(bottom.map(net)).to.deep.equal(high.slice(-300).map(net));
        grid.filters = {};
        grid.sort = [];
        grid.group = [{ column: 'band' }];
        grid.grandTotal = true;
        await grid.whenIdle();
        // Integers: the sums are exact whatever the order of addition.
        const sums: Record<string, number> = { high: 0, low: 0 };
        const counts: Record<string, number> = { high: 0, low: 0 };
        for (let i = 0; i < n; i++) {
          sums[band(i)] += total(i);
          counts[band(i)]++;
        }
        expect(grid.rowCount).to.equal(3);
        const info = (i: number) =>
          grid.getRow(i) as unknown as {
            count: number;
            aggregates: { total: number };
            group: { key: string; count: number; aggregates: { total: number } };
          };
        for (const i of [0, 1]) {
          const group = info(i).group;
          expect(group.count).to.equal(counts[group.key]);
          expect(group.aggregates.total).to.equal(sums[group.key]);
        }
        expect(info(2).aggregates.total).to.equal(sums.high + sums.low);
        expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.lessThan(400);
      });
      expect(seen).to.deep.equal([]);
    });
  });

  describe('with the other features of this slice', () => {
    it('is listed, hidden, moved and filtered from the side bar, and read by the advanced filter', async () => {
      const data = orders(200);
      const net = (row: Order) => n0(row.price) * n0(row.qty);
      const grid = await mount(
        {
          columns: [
            ...base,
            { id: 'net', header: 'Net', formula: '[price] * [qty]' },
            {
              id: 'size',
              header: 'Size',
              type: 'text',
              formula: 'IF([net] >= 500, "large", "small")',
            },
          ],
          data,
          rowId: 'id',
          sideBar: { open: 'columns' },
          advancedFilterBar: true,
        },
        // Tall enough for the windowed tree to hold every column above the three zones.
        { width: 800, height: 600 },
      );
      const tree = root(grid).querySelector('[role="tree"]') as HTMLElement;
      const key = (name: string, init: KeyboardEventInit = {}) =>
        tree.dispatchEvent(
          new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }),
        );
      const labels = () =>
        [...root(grid).querySelectorAll('[role="treeitem"] .option-label')].map(
          (el) => el.textContent,
        );
      expect(labels().slice(-2)).to.deep.equal(['Net', 'Size']);
      // Hide the column the other one reads: it is still computed.
      tree.focus();
      key('End');
      key('ArrowUp');
      key(' ');
      await grid.whenIdle();
      expect(grid.view.hidden).to.deep.equal(['net']);
      expect((await exported(grid, ['size'])).map((line) => line[0])).to.deep.equal(
        data.map((row) => (net(row) >= 500 ? 'large' : 'small')),
      );
      // Move the calculated column with the keyboard.
      key('ArrowDown');
      key('ArrowUp', { altKey: true });
      await grid.whenIdle();
      expect(grid.view.columnOrder?.slice(-2)).to.deep.equal(['size', 'net']);
      // A typed advanced filter over both.
      const input = root(grid).querySelector('[part~="advanced-filter-input"]') as HTMLInputElement;
      input.focus();
      input.value = '[Size] = "large" AND [Net] < 800';
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        data.filter((row) => net(row) >= 500 && net(row) < 800).map((row) => row.id),
      );
      // The Filters panel has a section for it, with the filter panel of a text column.
      const tabs = [...root(grid).querySelectorAll<HTMLElement>('[role="tab"]')];
      tabs[1].click();
      await grid.whenIdle();
      const head = [...root(grid).querySelectorAll<HTMLElement>('[part="side-section-head"]')].find(
        (el) => el.textContent === 'Size',
      ) as HTMLElement;
      head.click();
      await wait(50);
      const body = root(grid).querySelector(
        `#${head.getAttribute('aria-controls')}`,
      ) as HTMLElement;
      expect(body.querySelector('[part="filter-panel"]') !== null).to.equal(true);
      await expect(grid).to.be.accessible();
    });

    it('reads hidden columns and allows one comparison per expression', async () => {
      const data = orders(10);
      const grid = await mount({
        columns: [
          { id: 'price', type: 'number', hidden: true },
          { id: 'twice', formula: '[price] * 2' },
          { id: 'chain', type: 'boolean', formula: '1 < 2 < 3' },
          { id: 'grouped', type: 'boolean', formula: '(1 < 2) = TRUE' },
        ],
        data,
      });
      expect(
        grid.formulaIssues.map((issue) => [issue.columnId, issue.code, issue.position]),
      ).to.deep.equal([['chain', 'syntax', 7]]);
      expect(await exported(grid, ['twice', 'grouped'])).to.deep.equal(
        data.map((row) => [String(n0(row.price) * 2), 'true']),
      );
    });
  });

  describe('rules the README states', () => {
    it('treats error rows as blanks when sorting, filtering and aggregating', async () => {
      const data = [
        { id: 'a', n: 4, d: 2 },
        { id: 'b', n: 9, d: 0 },
        { id: 'c', n: 1, d: 1 },
        { id: 'd', n: 3, d: null },
        { id: 'e', n: 8, d: 4 },
      ];
      const grid = await mount({
        columns: [
          { id: 'id' },
          { id: 'n', type: 'number' },
          { id: 'd', type: 'number' },
          { id: 'q', formula: '[n] / [d]', aggregate: 'sum' },
        ],
        data,
        rowId: 'id',
        grandTotal: true,
        sort: [{ column: 'q', direction: 'asc' }],
      });
      // Blanks sort last in either direction, like in a data column.
      expect(rowIds(grid, 0, 3)).to.deep.equal(['c', 'a', 'e']);
      expect((rowIds(grid, 3, 5) as string[]).sort()).to.deep.equal(['b', 'd']);
      const total = grid.getRow(grid.rowCount - 1) as unknown as { aggregates: { q: number } };
      expect(total.aggregates.q).to.equal(5);
      grid.grandTotal = false;
      grid.filters = { q: { kind: 'number', op: 'blank' } };
      await grid.whenIdle();
      expect((rowIds(grid) as string[]).sort()).to.deep.equal(['b', 'd']);
      // In a text column the marker is the cell's text.
      grid.filters = {};
      grid.columns = [
        { id: 'id' },
        { id: 'n', type: 'number' },
        { id: 'd', type: 'number' },
        { id: 'q', type: 'text', formula: 'CONCAT("q", [n] / [d])' },
      ];
      grid.quickFilter = '#div';
      await grid.whenIdle();
      expect((rowIds(grid) as string[]).sort()).to.deep.equal(['b', 'd']);
    });

    it('gives a date column instants, like a date column of the data holding milliseconds', async () => {
      const day = 86_400_000;
      const data = [
        { id: 'a', placed: '2024-03-05', ms: Date.parse('2024-03-06') },
        { id: 'b', placed: null, ms: null },
        { id: 'c', placed: '2023-01-31T10:30:00Z', ms: Date.parse('2023-02-01T10:30:00Z') },
      ];
      const grid = await mount({
        columns: [
          { id: 'id' },
          { id: 'placed', type: 'date' },
          { id: 'ms', type: 'date' },
          { id: 'next', type: 'date', formula: `IF(ISBLANK([placed]), "", [placed] + ${day})` },
          { id: 'zero', type: 'date', formula: `[placed] + ${day}` },
        ],
        data,
        rowId: 'id',
      });
      const text = (row: number, id: string) =>
        (grid.getCellElement(row, id) as HTMLElement).textContent;
      for (const row of [0, 1, 2]) expect(text(row, 'next'), String(row)).to.equal(text(row, 'ms'));
      expect(text(1, 'next')).to.equal('');
      // A blank is 0 in arithmetic, also for dates.
      expect((await exported(grid, ['zero']))[1]).to.deep.equal(['1970-01-02']);
      expect(await exported(grid, ['next'])).to.deep.equal(await exported(grid, ['ms']));
      const formatted = async (id: string) =>
        await (
          await grid.exportCsv({ columns: [id], headers: false, values: 'formatted' } as never)
        ).text();
      expect(await formatted('next')).to.equal(await formatted('ms'));
      grid.sort = [{ column: 'next', direction: 'desc' }];
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(['a', 'c', 'b']);
      grid.filters = { next: { kind: 'date', op: 'equals', value: '2024-03-06' } };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(['a']);
      grid.filters = { next: { kind: 'date', op: 'blank' } };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(['b']);
    });

    it('computes at most 64 calculated columns', async () => {
      const columns: AeGridColumn[] = [{ id: 'n', type: 'number' }];
      for (let i = 0; i < 70; i++) columns.push({ id: `c${i}`, formula: `[n] + ${i}`, width: 60 });
      columns.push({ id: 'reader', formula: '[c69] + 1', width: 60 });
      const grid = await mount({ columns, data: [{ n: 1 }, { n: 2 }] });
      expect(grid.formulaIssues.map((issue) => `${issue.columnId}:${issue.code}`)).to.deep.equal([
        'c64:too-many',
        'c65:too-many',
        'c66:too-many',
        'c67:too-many',
        'c68:too-many',
        'c69:too-many',
        'reader:too-many',
      ]);
      expect(grid.formulaIssues[0].message).to.equal(
        'The grid computes at most 64 calculated columns',
      );
      expect(await exported(grid, ['c0', 'c63', 'c64', 'reader'])).to.deep.equal([
        ['1', '64', '#ERROR', '#ERROR'],
        ['2', '65', '#ERROR', '#ERROR'],
      ]);
    });

    it('reads doubled quotes, caps long text and reports the value of the active cell', async () => {
      const long = 'x'.repeat(20_000);
      const grid = await mount({
        columns: [
          { id: 't' },
          { id: 'quoted', type: 'text', formula: '"say ""hi"""' },
          { id: 'single', type: 'text', formula: "'it''s'" },
          { id: 'twice', type: 'text', formula: 'CONCAT([t], [t])' },
          { id: 'length', formula: 'LEN([t]) * 2' },
        ],
        data: [{ t: 'ab' }, { t: long }],
      });
      expect(await exported(grid, ['quoted', 'single', 'twice', 'length'])).to.deep.equal([
        ['say "hi"', "it's", 'abab', '4'],
        ['say "hi"', "it's", '#VALUE!', '40000'],
      ]);
      const focused = nextEvent<{ value: unknown; columnId: string }>(grid, 'ae-grid-cell-focus');
      grid.focusCell(0, 'length');
      const detail = (await focused).detail;
      expect([detail.columnId, detail.value]).to.deep.equal(['length', 4]);
      expect(Object.keys(grid.getRow(0)?.data as object)).to.deep.equal(['t']);
    });
  });

  it('describes an error cell and forgets it when the cell is reused', async () => {
    const data = orders(200);
    const grid = await mount({
      columns: [...base, { id: 'ratio', header: 'Ratio', formula: '[price] / [qty]' }],
      data,
      rowId: 'id',
    });
    const failing = data.findIndex((row) => n0(row.qty) === 0);
    const fine = data.findIndex((row) => n0(row.qty) !== 0);
    expect(failing).to.be.within(0, 8);
    const bad = grid.getCellElement(failing, 'ratio') as HTMLElement;
    expect(bad.textContent).to.equal('#DIV/0!');
    expect(bad.getAttribute('aria-description')).to.equal('Division by zero');
    expect(bad.hasAttribute('data-formula-error')).to.equal(true);
    const good = grid.getCellElement(fine, 'ratio') as HTMLElement;
    expect(good.hasAttribute('aria-description')).to.equal(false);
    await expect(grid).to.be.accessible();
    // Every rendered cell says what it shows, also after its element was reused for another row.
    for (const top of [600, 1900, 3300, 0]) {
      await scrollTo(grid, top);
      for (const cell of root(grid).querySelectorAll<HTMLElement>('[part~="cell"]')) {
        const marked = cell.hasAttribute('data-formula-error');
        expect(marked, cell.textContent ?? '').to.equal(cell.textContent === '#DIV/0!');
        expect(cell.hasAttribute('aria-description')).to.equal(marked);
      }
    }
    await wait(0);
  });
});
