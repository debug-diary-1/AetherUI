import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridAdvancedFilter,
  AeGridFilterEventDetail,
  AeGridRowId,
  AeGridViewChangeEventDetail,
} from '../src/index';
import { columnar, mount, nextEvent, people, peopleColumns, root, viewport } from './helpers';
import type { Person } from './helpers';

const data = people(600);
const ids = (predicate: (row: Person) => boolean, rows = data) =>
  rows.filter(predicate).map((row) => row.id);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ids of the displayed rows from `from` up to `to`. */
function rowIds(grid: AeGrid, from = 0, to = grid.rowCount): AeGridRowId[] {
  const out: AeGridRowId[] = [];
  for (let i = from; i < Math.min(to, grid.rowCount); i++) {
    out.push(grid.getRow(i)?.rowId as AeGridRowId);
  }
  return out;
}

const chrome = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="chrome"]');
const bar = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part="advanced-filter-bar"]');
const expression = (grid: AeGrid) =>
  root(grid).querySelector('[part~="advanced-filter-input"]') as HTMLInputElement;
const summary = (grid: AeGrid) =>
  root(grid).querySelector('[part="advanced-filter-summary"]') as HTMLElement;
const barButtons = (grid: AeGrid) => [
  ...(bar(grid) as HTMLElement).querySelectorAll<HTMLButtonElement>('button'),
];
const builder = (grid: AeGrid) =>
  root(grid).querySelector<HTMLElement>('[part~="advanced-filter-popup"]');
const controls = (grid: AeGrid, selector: string) => [
  ...(builder(grid) as HTMLElement).querySelectorAll<HTMLElement>(selector),
];
const buttonNamed = (grid: AeGrid, text: string) =>
  controls(grid, 'button').find((el) => el.textContent === text) as HTMLButtonElement;
const active = (grid: AeGrid) => root(grid).activeElement;

async function setControl(grid: AeGrid, control: HTMLElement, value: string): Promise<void> {
  (control as HTMLInputElement).value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
  await grid.whenIdle();
}

async function typeExpression(grid: AeGrid, text: string): Promise<void> {
  const input = expression(grid);
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }),
  );
  await grid.whenIdle();
}

/** Collect console warnings while `run` runs. */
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

const day = (text: string | null) => (text === null ? NaN : Date.parse(text));

const NESTED: AeGridAdvancedFilter = {
  op: 'and',
  conditions: [
    { column: 'city', kind: 'text', op: 'equals', value: 'oslo' },
    {
      op: 'or',
      conditions: [
        { column: 'amount', kind: 'number', op: 'gt', value: 20 },
        { column: 'name', kind: 'text', op: 'blank' },
      ],
    },
  ],
};
const nested = (row: Person) =>
  row.city === 'Oslo' && ((row.amount !== null && row.amount > 20) || row.name === null);

describe('ae-grid advanced filter', () => {
  describe('evaluation', () => {
    it('keeps the rows a nested AND/OR expression describes', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.advancedFilter = NESTED;
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(ids(nested));
      expect(grid.rowCount).to.be.greaterThan(0);
      expect(grid.advancedFilter).to.deep.equal(NESTED);
      grid.advancedFilter = null;
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(600);
      expect(grid.advancedFilter).to.equal(null);
    });

    it('evaluates NOT, dates, sets and a condition without a kind', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.advancedFilter = {
        op: 'and',
        conditions: [
          { op: 'not', conditions: [{ column: 'active', kind: 'set', values: [true] }] },
          { column: 'joined', kind: 'date', op: 'before', value: '2024-06-01' },
        ],
      };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        ids((row) => row.active !== true && day(row.joined) < Date.parse('2024-06-01')),
      );
      // `not` over several entries: not all of them hold.
      grid.advancedFilter = {
        op: 'or',
        conditions: [
          {
            op: 'not',
            conditions: [
              { column: 'city', kind: 'text', op: 'equals', value: 'Lima' },
              { column: 'active', kind: 'set', values: [false] },
            ],
          },
        ],
      };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        ids((row) => !(row.city === 'Lima' && row.active === false)),
      );
      // The kind defaults to the column's type.
      grid.advancedFilter = {
        op: 'and',
        conditions: [{ column: 'amount', op: 'between', value: 0, valueTo: 10 }],
      } as unknown as AeGridAdvancedFilter;
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        ids((row) => row.amount !== null && row.amount >= 0 && row.amount <= 10),
      );
      expect(grid.advancedFilter?.conditions[0]).to.deep.equal({
        column: 'amount',
        kind: 'number',
        op: 'between',
        value: 0,
        valueTo: 10,
      });
    });

    it('is combined with the column filters and the quick filter by AND', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.advancedFilter = NESTED;
      grid.filters = { active: { kind: 'set', values: [true, null] } };
      grid.quickFilter = 'a';
      await grid.whenIdle();
      const expected = ids((row) => nested(row) && row.active !== false);
      // The quick filter can only narrow what the other two leave.
      const shown = rowIds(grid);
      expect(shown.length).to.be.greaterThan(0);
      expect(shown.every((id) => expected.includes(id as string))).to.equal(true);
      grid.quickFilter = '';
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(expected);
      grid.sort = [{ column: 'amount', direction: 'desc' }];
      await grid.whenIdle();
      expect([...rowIds(grid)].sort()).to.deep.equal([...expected].sort());
    });

    it('compares integers beyond 2^53 exactly', async () => {
      const big = [9007199254740993n, 9007199254740992n, 9007199254740994n, 5n, null];
      const grid = await mount({
        columns: [
          { id: 'k', type: 'number' },
          { id: 'n', type: 'number' },
        ],
        data: big.map((n, k) => ({ k, n })),
      });
      grid.advancedFilter = {
        op: 'or',
        conditions: [
          { column: 'n', kind: 'number', op: 'equals', value: '9007199254740993' },
          { column: 'n', kind: 'number', op: 'lt', value: 6 },
        ],
      };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal([0, 3]);
      grid.advancedFilter = {
        op: 'and',
        conditions: [
          { column: 'n', kind: 'number', op: 'gt', value: '9007199254740992' },
          {
            op: 'not',
            conditions: [{ column: 'n', kind: 'number', op: 'equals', value: '9007199254740994' }],
          },
        ],
      };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal([0]);
    });

    it('applies to new data and after columns are assigned again', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.advancedFilter = NESTED;
      await grid.whenIdle();
      const more = people(900);
      grid.data = more;
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(ids(nested, more));
      grid.columns = peopleColumns.map((column) => ({ ...column }));
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(ids(nested, more));
    });
  });

  describe('events and view', () => {
    it('reports the filter with ae-grid-filter and ae-grid-view-change', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const filter = nextEvent<AeGridFilterEventDetail>(grid, 'ae-grid-filter');
      const view = nextEvent<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
      grid.advancedFilter = NESTED;
      const detail = (await filter).detail;
      expect(detail.advancedFilter).to.deep.equal(NESTED);
      expect('rowFilter' in detail).to.equal(false);
      expect(detail.filters).to.deep.equal({});
      expect(detail.rowCount).to.equal(ids(nested).length);
      expect(detail.totalRowCount).to.equal(600);
      expect(detail.source).to.equal('api');
      const changed = (await view).detail;
      expect(changed.reason).to.equal('filter');
      expect(changed.view.advancedFilter).to.deep.equal(NESTED);
      // An ordinary filter change reports the advanced filter too.
      const next = nextEvent<AeGridFilterEventDetail>(grid, 'ae-grid-filter');
      grid.quickFilter = 'oslo';
      expect((await next).detail.advancedFilter).to.deep.equal(NESTED);
      // Removing it reports a filter change without the key.
      const removed = nextEvent<AeGridFilterEventDetail>(grid, 'ae-grid-filter');
      grid.advancedFilter = null;
      expect((await removed).detail).to.deep.equal({
        filters: {},
        quickFilter: 'oslo',
        rowCount: ids((row) => row.city === 'Oslo').length,
        totalRowCount: 600,
        source: 'api',
      });
      grid.advancedFilter = NESTED;
      await grid.whenIdle();
      // Assigning an equal filter is not a change.
      let fired = 0;
      grid.addEventListener('ae-grid-filter', () => fired++);
      grid.advancedFilter = JSON.parse(JSON.stringify(NESTED));
      await grid.whenIdle();
      expect(fired).to.equal(0);
    });

    it('round-trips through the view', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      expect('advancedFilter' in grid.view).to.equal(false);
      grid.advancedFilter = NESTED;
      grid.sort = [{ column: 'name', direction: 'asc' }];
      await grid.whenIdle();
      const saved = JSON.parse(JSON.stringify(grid.view));
      expect(saved.advancedFilter).to.deep.equal(NESTED);
      const expected = rowIds(grid);
      const other = await mount({ columns: peopleColumns, data, rowId: 'id', view: saved });
      expect(rowIds(other)).to.deep.equal(expected);
      expect(JSON.parse(JSON.stringify(other.view))).to.deep.equal(saved);
      // A view without the key removes the filter.
      other.view = { sort: saved.sort };
      await other.whenIdle();
      expect(other.advancedFilter).to.equal(null);
      expect(other.rowCount).to.equal(600);
    });
  });

  describe('hostile input', () => {
    it('never shows unfiltered rows for a filter it cannot evaluate, and never throws', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const deep: Record<string, unknown> = { op: 'and', conditions: [] };
      let inner = deep;
      for (let i = 0; i < 40; i++) {
        const next = { op: 'and', conditions: [] as unknown[] };
        (inner.conditions as unknown[]).push(next);
        inner = next;
      }
      (inner.conditions as unknown[]).push({
        column: 'city',
        kind: 'text',
        op: 'equals',
        value: 'Oslo',
      });
      const wide = {
        op: 'or',
        conditions: Array.from({ length: 5000 }, () => ({
          column: 'city',
          kind: 'text',
          op: 'equals',
          value: 'Oslo',
        })),
      };
      const cyclic: Record<string, unknown> = { op: 'and', conditions: [] };
      (cyclic.conditions as unknown[]).push(cyclic);
      const inherited = Object.create({
        op: 'and',
        conditions: [{ column: 'city', kind: 'text', op: 'blank' }],
      });
      const cases: Array<[string, unknown, number]> = [
        ['deep', deep, 0],
        ['wide', wide, 0],
        ['cyclic', cyclic, 0],
        [
          'unknown column',
          { op: 'and', conditions: [{ column: 'nope', kind: 'text', op: 'blank' }] },
          0,
        ],
        [
          '__proto__',
          { op: 'and', conditions: [{ column: '__proto__', kind: 'text', op: 'blank' }] },
          0,
        ],
        ['bad op', { op: 'and', conditions: [{ column: 'city', kind: 'text', op: 'explode' }] }, 0],
        [
          'bad value',
          { op: 'and', conditions: [{ column: 'amount', kind: 'number', op: 'gt', value: {} }] },
          0,
        ],
        ['bad entries', { op: 'and', conditions: [null, 7, 'x'] }, 0],
        // Nothing to evaluate: no filter.
        ['empty', { op: 'and', conditions: [] }, 600],
        ['empty group', { op: 'and', conditions: [{ op: 'or', conditions: [] }] }, 600],
        // Only own properties are read: an object that inherits its content says nothing.
        ['inherited', inherited, 0],
        ['text', '[city] = 1', 600],
        ['number', 42, 600],
        ['array', [], 600],
      ];
      const seen = await warnings(async () => {
        for (const [name, filter, count] of cases) {
          grid.advancedFilter = filter as AeGridAdvancedFilter;
          await grid.whenIdle();
          expect(grid.rowCount, name).to.equal(count);
          // What the grid keeps is always plain, bounded JSON.
          expect(JSON.stringify(grid.advancedFilter).length, name).to.be.lessThan(2000);
        }
      });
      expect(seen.length).to.be.greaterThan(0);
      grid.advancedFilter = null;
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(600);
    });
  });

  describe('row filter', () => {
    it('keeps or leaves out rows by id', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const wanted = data.filter((_, index) => index % 3 === 0).map((row) => row.id);
      const filter = nextEvent<AeGridFilterEventDetail>(grid, 'ae-grid-filter');
      grid.rowFilter = { ids: [...wanted, 'no-such-row', 'p0'] };
      const detail = (await filter).detail;
      expect(detail.rowFilter).to.deep.equal({ mode: 'include', count: wanted.length + 2 });
      expect('advancedFilter' in detail).to.equal(false);
      expect(detail.rowCount).to.equal(wanted.length);
      expect(rowIds(grid)).to.deep.equal(wanted);
      expect(grid.rowFilter?.mode).to.equal('include');
      expect('rowFilter' in grid.view).to.equal(false);
      grid.rowFilter = { ids: wanted, mode: 'exclude' };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        data.filter((_, index) => index % 3 !== 0).map((row) => row.id),
      );
      // Combined with the other filters by AND.
      grid.advancedFilter = NESTED;
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal(
        data.filter((row, index) => index % 3 !== 0 && nested(row)).map((row) => row.id),
      );
      grid.rowFilter = null;
      grid.advancedFilter = null;
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(600);
      // An empty list of rows to keep keeps none.
      grid.rowFilter = { ids: [] };
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(0);
    });

    it('takes row indices when there is no rowId, also as a typed array', async () => {
      const { data: numbers, columns } = columnar(1000);
      const grid = await mount({ columns, data: numbers });
      grid.rowFilter = { ids: new Uint32Array([5, 7, 999, 4000]) };
      await grid.whenIdle();
      expect(rowIds(grid)).to.deep.equal([5, 7, 999]);
      grid.rowFilter = { ids: [1, 2, 2.5, -1, NaN], mode: 'exclude' };
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(998);
      expect(rowIds(grid, 0, 3)).to.deep.equal([0, 3, 4]);
    });

    it('ignores what is not a row filter', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const seen = await warnings(async () => {
        const junk = [7, 'p1', [], { ids: 'p1' }, { ids: { length: 3 } }, { mode: 'exclude' }];
        for (const value of junk) {
          grid.rowFilter = value as never;
          await grid.whenIdle();
          expect(grid.rowCount).to.equal(600);
          expect(grid.rowFilter).to.equal(null);
        }
        grid.rowFilter = { ids: ['p1', null, {}, 'p2'], mode: 'sideways' } as never;
        await grid.whenIdle();
        expect(rowIds(grid)).to.deep.equal(['p1', 'p2']);
      });
      expect(seen.length).to.be.greaterThan(0);
    });
  });

  describe('bar', () => {
    it('shows the filter in words and as an expression, above the header', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      expect(chrome(grid) === null).to.equal(true);
      const height = viewport(grid).clientHeight;
      grid.advancedFilterBar = true;
      await grid.whenIdle();
      expect(bar(grid) !== null).to.equal(true);
      expect(viewport(grid).clientHeight).to.equal(height - 40);
      expect(summary(grid).textContent).to.equal('No advanced filter');
      expect(expression(grid).value).to.equal('');
      grid.advancedFilter = NESTED;
      await grid.whenIdle();
      expect(summary(grid).textContent).to.equal(
        'City equals "oslo" AND (Amount > 20 OR Name is blank)',
      );
      expect(expression(grid).value).to.equal(
        '[City] = "oslo" AND ([Amount] > 20 OR [Name] blank)',
      );
      // The bar is above the header and the rows are below it.
      const barBox = (bar(grid) as HTMLElement).getBoundingClientRect();
      const headerBox = (
        root(grid).querySelector('[part="header"]') as HTMLElement
      ).getBoundingClientRect();
      expect(barBox.bottom).to.be.at.most(headerBox.top + 1);
      grid.advancedFilterBar = false;
      await grid.whenIdle();
      expect(viewport(grid).clientHeight).to.equal(height);
      expect((chrome(grid) as HTMLElement).hidden).to.equal(true);
      expect(rowIds(grid)).to.deep.equal(ids(nested));
    });

    it('applies a typed expression and reads back what it means', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        advancedFilterBar: true,
      });
      const filter = nextEvent<AeGridFilterEventDetail>(grid, 'ae-grid-filter');
      await typeExpression(
        grid,
        `[City] = "Lima" and not (amount >= 10 or [Name] startsWith 'a') AND joined > "2024-03-01"`,
      );
      expect((await filter).detail.source).to.equal('user');
      expect(grid.advancedFilter).to.deep.equal({
        op: 'and',
        conditions: [
          { column: 'city', kind: 'text', op: 'equals', value: 'Lima' },
          {
            op: 'not',
            conditions: [
              {
                op: 'or',
                conditions: [
                  { column: 'amount', kind: 'number', op: 'gte', value: 10 },
                  { column: 'name', kind: 'text', op: 'startsWith', value: 'a' },
                ],
              },
            ],
          },
          { column: 'joined', kind: 'date', op: 'after', value: '2024-03-01' },
        ],
      });
      expect(rowIds(grid)).to.deep.equal(
        ids(
          (row) =>
            row.city === 'Lima' &&
            !(
              (row.amount !== null && row.amount >= 10) ||
              (row.name !== null && row.name.toLowerCase().startsWith('a'))
            ) &&
            day(row.joined) >= Date.parse('2024-03-02'),
        ),
      );
      expect(expression(grid).getAttribute('aria-invalid')).to.equal(null);
      // Booleans, blanks and negative numbers.
      await typeExpression(grid, '[Active] = true OR [Amount] < -5 OR [Joined] blank');
      expect(rowIds(grid)).to.deep.equal(
        ids(
          (row) =>
            row.active === true || (row.amount !== null && row.amount < -5) || row.joined === null,
        ),
      );
      // A column in quotes, a bare word as the value, <> and a doubled quote.
      await typeExpression(grid, `"City" <> Oslo and [Name] != "say ""hi"""`);
      expect(grid.advancedFilter).to.deep.equal({
        op: 'and',
        conditions: [
          { column: 'city', kind: 'text', op: 'notEquals', value: 'Oslo' },
          { column: 'name', kind: 'text', op: 'notEquals', value: 'say "hi"' },
        ],
      });
      // What was typed stays while the field has focus; leaving it shows the grid's own wording.
      expect(expression(grid).value).to.equal(`"City" <> Oslo and [Name] != "say ""hi"""`);
      expression(grid).blur();
      expect(expression(grid).value).to.equal('[City] != "Oslo" AND [Name] != "say ""hi"""');
      await typeExpression(grid, '   ');
      expect(grid.advancedFilter).to.equal(null);
      expect(grid.rowCount).to.equal(600);
    });

    it('reports a mistake with its position and changes nothing', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        advancedFilterBar: true,
        advancedFilter: NESTED,
      });
      const cases: Array<[string, string]> = [
        ['[City] = "Oslo" AND [Nope] > 1', 'Unknown column "Nope" (at character 21)'],
        ['[City] > 5', 'This operator cannot be used with the column "City" (at character 8)'],
        ['[Amount] = abc', 'Expected a number (at character 12)'],
        ['[Amount] = ', 'Expected a value (at character 12)'],
        ['([City] = "x"', 'Expected a closing parenthesis (at character 14)'],
        ['[City] = "x', 'A quote or bracket is not closed (at character 10)'],
        [
          '[City] = "x" [Name] blank',
          'Expected AND, OR or the end of the expression (at character 14)',
        ],
        ['[City] ~ 3', 'Unexpected character (at character 8)'],
        ['[Joined] = "soon"', 'Expected a date (at character 12)'],
        ['[Active] = maybe', 'Expected true or false (at character 12)'],
        ['constructor = 1', 'Unknown column "constructor" (at character 1)'],
      ];
      for (const [text, message] of cases) {
        await typeExpression(grid, text);
        expect(summary(grid).textContent, text).to.equal(message);
        expect(expression(grid).getAttribute('aria-invalid'), text).to.equal('true');
        expect(grid.advancedFilter, text).to.deep.equal(NESTED);
      }
      // Far too deep, far too long: refused, never a hang.
      await typeExpression(grid, `${'('.repeat(60)}[City] blank${')'.repeat(60)}`);
      expect(summary(grid).textContent).to.contain('The expression is too long or nested too deep');
      await typeExpression(grid, `[City] blank ${'OR [City] blank '.repeat(2000)}`);
      expect(summary(grid).textContent).to.contain('The expression is too long or nested too deep');
      expect(grid.advancedFilter).to.deep.equal(NESTED);
      // Escape goes back to the filter in effect.
      expression(grid).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      expect(expression(grid).value).to.equal(
        '[City] = "oslo" AND ([Amount] > 20 OR [Name] blank)',
      );
      expect(expression(grid).getAttribute('aria-invalid')).to.equal(null);
      // Clear removes the filter.
      barButtons(grid)[1].click();
      await grid.whenIdle();
      expect(grid.advancedFilter).to.equal(null);
      expect(barButtons(grid)[1].disabled).to.equal(true);
    });

    it('survives re-renders, new messages and a filter it cannot type', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        advancedFilterBar: true,
      });
      grid.loading = true;
      await grid.whenIdle();
      grid.loading = false;
      grid.data = [];
      await grid.whenIdle();
      grid.data = data;
      await grid.whenIdle();
      expect((bar(grid) as HTMLElement).isConnected).to.equal(true);
      grid.advancedFilter = {
        op: 'and',
        conditions: [{ column: 'city', kind: 'set', values: ['Oslo', 'Lima'] }],
      };
      await grid.whenIdle();
      expect(expression(grid).value).to.equal('');
      expect(summary(grid).textContent).to.equal('City 2 values selected');
      grid.messages = { advAnd: 'UND', advNone: 'Kein Filter' };
      grid.advancedFilter = {
        op: 'and',
        conditions: [
          { column: 'city', kind: 'text', op: 'blank' },
          { column: 'name', kind: 'text', op: 'blank' },
        ],
      };
      await grid.whenIdle();
      expect(summary(grid).textContent).to.equal('City is blank UND Name is blank');
      grid.advancedFilter = null;
      await grid.whenIdle();
      expect(summary(grid).textContent).to.equal('Kein Filter');
    });
  });

  describe('builder', () => {
    it('builds a filter from columns, operators and values', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.openAdvancedFilter();
      const dialog = builder(grid) as HTMLElement;
      expect(dialog.getAttribute('role')).to.equal('dialog');
      expect(dialog.getAttribute('aria-label')).to.equal('Advanced filter');
      // Focus is on the first control, and every control is a native one.
      expect(active(grid) === controls(grid, 'select')[0]).to.equal(true);
      await setControl(grid, controls(grid, 'select')[1], 'city');
      expect(active(grid) === controls(grid, 'select')[1]).to.equal(true);
      await setControl(grid, controls(grid, 'select')[2], 'equals');
      await setControl(grid, controls(grid, 'input')[0], 'Oslo');
      buttonNamed(grid, 'Add group').click();
      const selects = controls(grid, 'select');
      // The new group: its match select, then its first condition.
      expect(active(grid) === selects[3]).to.equal(true);
      expect((selects[3] as HTMLSelectElement).value).to.equal('or');
      await setControl(grid, selects[4], 'amount');
      await setControl(grid, controls(grid, 'select')[5], 'gt');
      await setControl(grid, controls(grid, 'input')[1], '20');
      // A second condition in the inner group.
      const adds = controls(grid, 'button').filter((el) => el.textContent === 'Add condition');
      adds[0].click();
      await setControl(grid, controls(grid, 'select')[6], 'name');
      await setControl(grid, controls(grid, 'select')[7], 'blank');
      expect(controls(grid, 'input').length).to.equal(2);
      await expect(grid).to.be.accessible();
      const filter = nextEvent<AeGridFilterEventDetail>(grid, 'ae-grid-filter');
      buttonNamed(grid, 'Apply').click();
      expect((await filter).detail.source).to.equal('user');
      expect(builder(grid) === null).to.equal(true);
      expect(grid.advancedFilter).to.deep.equal({
        op: 'and',
        conditions: [
          { column: 'city', kind: 'text', op: 'equals', value: 'Oslo' },
          {
            op: 'or',
            conditions: [
              { column: 'amount', kind: 'number', op: 'gt', value: 20 },
              { column: 'name', kind: 'text', op: 'blank' },
            ],
          },
        ],
      });
      expect(rowIds(grid)).to.deep.equal(ids(nested));
    });

    it('shows the filter in effect, edits it, and keeps what it cannot show', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        advancedFilterBar: true,
        advancedFilter: {
          op: 'or',
          conditions: [
            { column: 'city', kind: 'set', values: ['Oslo', 'Pune'] },
            { column: 'amount', kind: 'number', op: 'between', value: 1, valueTo: 5 },
            { column: 'active', kind: 'set', values: [false] },
            { column: 'joined', kind: 'date', op: 'equals', value: '2024-05-05' },
          ],
        },
      });
      barButtons(grid)[0].click();
      const selects = controls(grid, 'select') as HTMLSelectElement[];
      expect(selects.map((el) => el.value)).to.deep.equal([
        'or',
        'amount',
        'between',
        'active',
        'false',
        'joined',
        'equals',
      ]);
      expect((controls(grid, 'input') as HTMLInputElement[]).map((el) => el.value)).to.deep.equal([
        '1',
        '5',
        '2024-05-05',
      ]);
      expect(controls(grid, '.adv-custom')[0].textContent).to.equal('City 2 values selected');
      // Remove the date condition and change the range.
      const removes = controls(grid, 'button[aria-label="Remove condition"]');
      expect(removes.length).to.equal(4);
      removes[3].click();
      await setControl(grid, controls(grid, 'input')[1], '-3');
      buttonNamed(grid, 'Apply').click();
      await grid.whenIdle();
      expect(grid.advancedFilter).to.deep.equal({
        op: 'or',
        conditions: [
          { column: 'city', kind: 'set', values: ['Oslo', 'Pune'] },
          { column: 'amount', kind: 'number', op: 'between', value: -3, valueTo: 1 },
          { column: 'active', kind: 'set', values: [false] },
        ],
      });
      // Focus went back to the button that opened the builder.
      expect(active(grid) === barButtons(grid)[0]).to.equal(true);
    });

    it('points at an incomplete condition instead of applying it', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.openAdvancedFilter();
      await setControl(grid, controls(grid, 'select')[1], 'amount');
      buttonNamed(grid, 'Apply').click();
      await grid.whenIdle();
      expect(builder(grid) !== null).to.equal(true);
      const input = controls(grid, 'input')[0];
      expect(input.getAttribute('aria-invalid')).to.equal('true');
      expect(active(grid) === input).to.equal(true);
      expect(controls(grid, '[role="status"]')[0].textContent).to.equal(
        'Fill in or remove the marked conditions',
      );
      expect(grid.advancedFilter).to.equal(null);
      await setControl(grid, input, '12');
      expect(input.getAttribute('aria-invalid')).to.equal(null);
      // Enter in a value applies.
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await grid.whenIdle();
      expect(grid.advancedFilter).to.deep.equal({
        op: 'and',
        conditions: [{ column: 'amount', kind: 'number', op: 'equals', value: 12 }],
      });
    });

    it('closes with Escape, Cancel and Clear, and is no keyboard trap', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        advancedFilter: NESTED,
      });
      grid.focusCell(2, 'name');
      grid.openAdvancedFilter();
      const first = controls(grid, 'select')[0];
      // Keys typed in the builder never reach the grid.
      let leaked = 0;
      grid.addEventListener('ae-grid-cell-focus', () => leaked++);
      first.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }),
      );
      expect(leaked).to.equal(0);
      first.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      expect(builder(grid) === null).to.equal(true);
      // Focus is back on the active cell.
      expect(active(grid) === grid.getCellElement(2, 'name')).to.equal(true);
      expect(grid.advancedFilter).to.deep.equal(NESTED);
      grid.openAdvancedFilter();
      buttonNamed(grid, 'Cancel').click();
      expect(builder(grid) === null).to.equal(true);
      expect(grid.advancedFilter).to.deep.equal(NESTED);
      // Focus leaving the dialog (Tab past its last button) closes it.
      grid.openAdvancedFilter();
      (grid.getCellElement(2, 'name') as HTMLElement).focus();
      await wait(20);
      expect(builder(grid) === null).to.equal(true);
      grid.openAdvancedFilter();
      buttonNamed(grid, 'Clear').click();
      await grid.whenIdle();
      expect(grid.advancedFilter).to.equal(null);
      grid.openAdvancedFilter();
      grid.closeAdvancedFilter();
      expect(builder(grid) === null).to.equal(true);
    });

    it('stays within the limits of the filter', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.openAdvancedFilter();
      for (let level = 1; level < 5; level++) {
        // The innermost group comes first in the document.
        const adds = controls(grid, 'button').filter((el) => el.textContent === 'Add group');
        (adds[0] as HTMLButtonElement).click();
      }
      const adds = controls(grid, 'button').filter(
        (el) => el.textContent === 'Add group',
      ) as HTMLButtonElement[];
      expect(adds.length).to.equal(5);
      expect(adds.map((el) => el.disabled)).to.deep.equal([true, false, false, false, false]);
      expect(controls(grid, '[role="group"][aria-label^="Group"]').length).to.equal(5);
      // What the builder allows is what the grid accepts.
      for (const select of controls(grid, 'select[aria-label="Operator"]')) {
        (select as HTMLSelectElement).value = 'blank';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      buttonNamed(grid, 'Apply').click();
      await grid.whenIdle();
      const text = JSON.stringify(grid.advancedFilter);
      expect(text.includes('invalid')).to.equal(false);
      expect(text.split('"conditions"').length - 1).to.equal(5);
      expect(grid.rowCount).to.equal(0);
    });
  });

  describe('leaving and entering the document', () => {
    it('keeps working after the grid was removed and inserted again', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        advancedFilterBar: true,
      });
      await typeExpression(grid, '[City] = "Oslo"');
      grid.openAdvancedFilter();
      expect(builder(grid) !== null).to.equal(true);
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      // The builder does not outlive the document.
      expect(builder(grid) === null).to.equal(true);
      parent.append(grid);
      await grid.whenIdle();
      expect((bar(grid) as HTMLElement).isConnected).to.equal(true);
      expect(rowIds(grid)).to.deep.equal(ids((row) => row.city === 'Oslo'));
      let fired = 0;
      grid.addEventListener('ae-grid-filter', () => fired++);
      // The typed expression.
      await typeExpression(grid, '[City] = "Lima"');
      expect(fired).to.equal(1);
      expect(rowIds(grid)).to.deep.equal(ids((row) => row.city === 'Lima'));
      // The builder, opened from the bar.
      barButtons(grid)[0].click();
      await setControl(grid, controls(grid, 'input')[0], 'Pune');
      buttonNamed(grid, 'Apply').click();
      await grid.whenIdle();
      expect(fired).to.equal(2);
      expect(rowIds(grid)).to.deep.equal(ids((row) => row.city === 'Pune'));
      expect(summary(grid).textContent).to.equal('City equals "Pune"');
      // The row filter.
      grid.rowFilter = { ids: ['p1', 'p2', 'p3'], mode: 'exclude' };
      await grid.whenIdle();
      expect(fired).to.equal(3);
      // Clear in the bar.
      barButtons(grid)[1].click();
      await grid.whenIdle();
      expect(fired).to.equal(4);
      expect(grid.rowCount).to.equal(597);
    });
  });

  describe('accessibility', () => {
    it('passes axe with the bar, with an error, and under grouping', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        advancedFilterBar: true,
        advancedFilter: NESTED,
      });
      await expect(grid).to.be.accessible();
      expect((chrome(grid) as HTMLElement).getAttribute('role')).to.equal('row');
      expect((bar(grid) as HTMLElement).parentElement?.getAttribute('role')).to.equal('gridcell');
      expect(expression(grid).getAttribute('aria-label')).to.equal('Advanced filter expression');
      expect(expression(grid).getAttribute('aria-describedby')).to.equal(summary(grid).id);
      await typeExpression(grid, '[City] =');
      await expect(grid).to.be.accessible();
      grid.group = [{ column: 'city' }];
      await grid.whenIdle();
      expect(grid.getAttribute('role')).to.equal('treegrid');
      grid.openAdvancedFilter();
      await expect(grid).to.be.accessible();
    });

    it('works right to left', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        advancedFilterBar: true,
        dir: 'rtl',
      });
      const input = expression(grid).getBoundingClientRect();
      const edit = barButtons(grid)[0].getBoundingClientRect();
      expect(input.left).to.be.greaterThan(edit.right);
      grid.openAdvancedFilter();
      const dialog = (builder(grid) as HTMLElement).getBoundingClientRect();
      expect(dialog.left).to.be.at.least(0);
      expect(dialog.right).to.be.at.most(window.innerWidth);
    });
  });

  describe('one million rows', () => {
    it('filters in the Worker and agrees with a reference', async function () {
      this.timeout(180000);
      const n = 1_000_000;
      const { data: numbers, columns } = columnar(n);
      const cities = ['Oslo', 'Lima', 'Pune', 'Kyiv', 'Bergen'];
      const city: string[] = [];
      for (let i = 0; i < n; i++) city.push(cities[(i * 7) % cities.length]);
      const c = numbers.columns as Record<string, Float64Array>;
      const grid = await mount({
        columns: [...columns, { id: 'city', header: 'City', width: 100 }],
        data: { columns: { ...numbers.columns, city }, rowCount: n },
      });
      const seen = await warnings(async () => {
        grid.advancedFilter = {
          op: 'and',
          conditions: [
            {
              op: 'or',
              conditions: [
                { column: 'c1', kind: 'number', op: 'lt', value: 20000 },
                { column: 'c2', kind: 'number', op: 'gt', value: 90000 },
              ],
            },
            {
              op: 'not',
              conditions: [{ column: 'city', kind: 'text', op: 'equals', value: 'oslo' }],
            },
          ],
        };
        grid.filters = { c3: { kind: 'number', op: 'gte', value: 50000 } };
        grid.quickFilter = '77';
        await grid.whenIdle();
        const reference: number[] = [];
        for (let i = 0; i < n; i++) {
          if (!(c.c1[i] < 20000 || c.c2[i] > 90000)) continue;
          if (city[i] === 'Oslo') continue;
          if (!(c.c3[i] >= 50000)) continue;
          if (
            !String(i).includes('77') &&
            !String(c.c1[i]).includes('77') &&
            !String(c.c2[i]).includes('77') &&
            !String(c.c3[i]).includes('77')
          ) {
            continue;
          }
          reference.push(i);
        }
        expect(reference.length).to.be.greaterThan(1000);
        expect(grid.filteredRowCount).to.equal(reference.length);
        expect(rowIds(grid, 0, 300)).to.deep.equal(reference.slice(0, 300));
        expect(rowIds(grid, reference.length - 300)).to.deep.equal(reference.slice(-300));
        const middle = reference.length >> 1;
        expect(rowIds(grid, middle, middle + 300)).to.deep.equal(
          reference.slice(middle, middle + 300),
        );
        // The row filter on top: half a million ids as a typed array.
        const even = new Uint32Array(n / 2);
        for (let i = 0; i < even.length; i++) even[i] = i * 2;
        grid.rowFilter = { ids: even };
        await grid.whenIdle();
        const kept = reference.filter((i) => i % 2 === 0);
        expect(grid.filteredRowCount).to.equal(kept.length);
        expect(rowIds(grid, 0, 300)).to.deep.equal(kept.slice(0, 300));
        grid.rowFilter = { ids: even, mode: 'exclude' };
        grid.advancedFilter = null;
        grid.filters = {};
        grid.quickFilter = '';
        await grid.whenIdle();
        expect(grid.filteredRowCount).to.equal(n / 2);
        expect(rowIds(grid, 0, 4)).to.deep.equal([1, 3, 5, 7]);
        // The DOM stays bounded.
        expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.lessThan(400);
      });
      // A Worker failure would be reported as a warning and computed on the main thread.
      expect(seen).to.deep.equal([]);
    });

    it('agrees with the reference above the Worker threshold with text ids', async function () {
      this.timeout(120000);
      const many = people(60_000);
      const grid = await mount({ columns: peopleColumns, data: many, rowId: 'id' });
      const seen = await warnings(async () => {
        grid.advancedFilter = NESTED;
        const third = many.filter((_, index) => index % 3 === 0).map((row) => row.id);
        grid.rowFilter = { ids: third, mode: 'exclude' };
        await grid.whenIdle();
        const expected = many
          .filter((row, index) => index % 3 !== 0 && nested(row))
          .map((row) => row.id);
        expect(grid.filteredRowCount).to.equal(expected.length);
        expect(rowIds(grid, 0, 500)).to.deep.equal(expected.slice(0, 500));
        expect(rowIds(grid, expected.length - 500)).to.deep.equal(expected.slice(-500));
      });
      expect(seen).to.deep.equal([]);
    });
  });
});
