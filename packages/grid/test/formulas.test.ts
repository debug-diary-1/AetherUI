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
      const grid = await mount({ columns, data: [{ x: 1 }] }, { width: 800, height: 200 });
      expect(grid.formulaIssues).to.deep.equal([]);
      const [row] = await exported(
        grid,
        columns.map((column) => column.id as string),
      );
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
