import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFilter, AeGridFilters } from '../src/index';
import { mount, people, peopleColumns, root } from './helpers';
import type { Person } from './helpers';

const data = people(600);
const ids = (rows: Person[], predicate: (row: Person) => boolean) =>
  rows.filter(predicate).map((row) => row.id);
const sorted = (list: Array<string | number>) => [...list].sort();
const popup = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="popup"]');
const header = (grid: AeGrid, columnId: string) => grid.getCellElement(-1, columnId) as HTMLElement;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The controls of the panel's two condition rows, and the AND/OR radios. */
function conditionControls(grid: AeGrid) {
  const panel = popup(grid) as HTMLElement;
  const rows = [...panel.querySelectorAll<HTMLElement>('.filter-condition-row')];
  return {
    rows: rows.map((row) => ({
      op: row.querySelector('select') as HTMLSelectElement,
      inputs: [...row.querySelectorAll<HTMLInputElement>('input:not([type="checkbox"])')],
    })),
    radios: [...panel.querySelectorAll<HTMLInputElement>('input[type="radio"]')],
    join: panel.querySelector('[role="radiogroup"]') as HTMLElement,
  };
}

async function enter(grid: AeGrid, control: HTMLInputElement | HTMLSelectElement, value: string) {
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
  await grid.whenIdle();
}

async function warnings(work: () => Promise<void> | void): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await work();
  } finally {
    console.warn = original;
  }
  return seen;
}

const between: AeGridFilter = {
  kind: 'compound',
  join: 'and',
  conditions: [
    { kind: 'number', op: 'gt', value: 5 },
    { kind: 'number', op: 'lte', value: 20 },
  ],
};

describe('ae-grid fixes: AND / OR conditions on one column', () => {
  it('filters by two conditions joined by AND or OR, as data', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const check = async (filters: AeGridFilters, predicate: (row: Person) => boolean) => {
      grid.filters = filters;
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal(filters);
      expect(sorted(grid.getRowIds()), JSON.stringify(filters)).to.deep.equal(
        sorted(ids(data, predicate)),
      );
      expect(grid.rowCount).to.be.greaterThan(0);
      expect(grid.rowCount).to.be.lessThan(600);
    };
    const amount = (row: Person) => row.amount as number;
    await check(
      { amount: between },
      (row) => row.amount !== null && amount(row) > 5 && amount(row) <= 20,
    );
    await check(
      {
        amount: {
          kind: 'compound',
          join: 'or',
          conditions: [
            { kind: 'number', op: 'lt', value: 0 },
            { kind: 'number', op: 'blank' },
          ],
        },
      },
      (row) => row.amount === null || amount(row) < 0,
    );
    await check(
      {
        name: {
          kind: 'compound',
          join: 'or',
          conditions: [
            { kind: 'text', op: 'startsWith', value: 'A' },
            { kind: 'text', op: 'endsWith', value: 'e', caseSensitive: true },
          ],
        },
      },
      (row) => (row.name ?? '').toLowerCase().startsWith('a') || (row.name ?? '').endsWith('e'),
    );
    await check(
      {
        name: {
          kind: 'compound',
          join: 'and',
          conditions: [
            { kind: 'text', op: 'contains', value: 'a' },
            { kind: 'text', op: 'notContains', value: 'e' },
          ],
        },
        amount: between,
      },
      (row) =>
        row.name !== null &&
        row.name.toLowerCase().includes('a') &&
        !row.name.toLowerCase().includes('e') &&
        row.amount !== null &&
        amount(row) > 5 &&
        amount(row) <= 20,
    );
    const days = [...new Set(data.map((row) => row.joined).filter(Boolean))].sort() as string[];
    const [low, high] = [
      days[Math.floor(days.length / 3)],
      days[Math.floor((2 * days.length) / 3)],
    ];
    await check(
      {
        joined: {
          kind: 'compound',
          join: 'or',
          conditions: [
            { kind: 'date', op: 'before', value: low },
            { kind: 'date', op: 'after', value: high },
          ],
        },
      },
      (row) => row.joined !== null && (row.joined < low || row.joined > high),
    );

    // The view carries it, as plain JSON, to another grid.
    grid.filters = { amount: between };
    await grid.whenIdle();
    const view = JSON.parse(JSON.stringify(grid.view));
    expect(view.filters).to.deep.equal({ amount: between });
    const other = await mount({ columns: peopleColumns, data, rowId: 'id', view });
    expect(other.filters).to.deep.equal({ amount: between });
    expect(other.getRowIds()).to.deep.equal(grid.getRowIds());
    // The header says what is filtered, and the filter row shows it as a summary button.
    expect(header(grid, 'amount').hasAttribute('data-filtered')).to.equal(true);
    other.filterRow = true;
    await other.whenIdle();
    const summary = header(other, 'amount').querySelector('[part="filter-summary"]') as HTMLElement;
    expect(summary.textContent).to.equal('> 5 and ≤ 20');
    summary.click();
    expect(popup(other)?.getAttribute('aria-label')).to.equal('Filter: Amount');
  });

  it('keeps the single shape, reduces one condition to it, and refuses what it cannot read', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const single: AeGridFilter = { kind: 'number', op: 'gt', value: 20 };
    grid.filters = { amount: single };
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ amount: single });
    const count = grid.rowCount;
    grid.filters = { amount: { kind: 'compound', join: 'or', conditions: [single] } };
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ amount: single });
    expect(grid.rowCount).to.equal(count);

    // More than two conditions: the first two are used, with a warning.
    const seen = await warnings(async () => {
      grid.filters = {
        amount: {
          kind: 'compound',
          join: 'and',
          conditions: [...between.conditions, { kind: 'number', op: 'lt', value: 1 }],
        } as AeGridFilter,
      };
      await grid.whenIdle();
    });
    expect(grid.filters).to.deep.equal({ amount: between });
    expect(seen.some((text) => text.includes('2'))).to.equal(true);

    const hostile: unknown[] = [
      { kind: 'compound', join: 'xor', conditions: between.conditions },
      { kind: 'compound', join: 'and' },
      { kind: 'compound', join: 'and', conditions: [] },
      { kind: 'compound', join: 'and', conditions: 'gt 5' },
      {
        kind: 'compound',
        join: 'and',
        conditions: [single, { kind: 'text', op: 'contains', value: 'a' }],
      },
      // Quick slice: with `and` this is a condition and a value list (a combined filter).
      { kind: 'compound', join: 'or', conditions: [single, { kind: 'set', values: [1] }] },
      { kind: 'compound', join: 'and', conditions: [single, between] },
      {
        kind: 'compound',
        join: 'and',
        conditions: [single, { kind: 'number', op: 'gt', value: 'x' }],
      },
      { kind: 'compound', join: 'and', conditions: [single, null] },
    ];
    for (const filter of hostile) {
      await warnings(async () => {
        grid.filters = { amount: filter as AeGridFilter };
        await grid.whenIdle();
      });
      expect(grid.filters, JSON.stringify(filter)).to.deep.equal({ amount: { kind: 'invalid' } });
      expect(grid.rowCount, JSON.stringify(filter)).to.equal(0);
    }
  });

  for (const [rowCount, where] of [
    [2000, 'on the main thread'],
    [120_000, 'in the Worker'],
  ] as const) {
    it(`compares big integers exactly in both conditions (${where})`, async function () {
      this.timeout(60_000);
      const base = BigInt('9007199254740992'); // 2^53: the integers after it are not doubles
      const big = new BigInt64Array(rowCount);
      const small = new Float64Array(rowCount);
      for (let i = 0; i < rowCount; i++) {
        big[i] = base + BigInt(i % 1000);
        small[i] = i % 1000;
      }
      const grid = await mount({
        columns: [
          { id: 'big', type: 'number' },
          { id: 'small', type: 'number' },
        ],
        data: { columns: { big, small }, rowCount },
      });
      const per = rowCount / 1000;
      const set = async (join: 'and' | 'or', a: AeGridFilter, b: AeGridFilter) => {
        grid.filters = { big: { kind: 'compound', join, conditions: [a, b] } as AeGridFilter };
        await grid.whenIdle();
        return grid.rowCount;
      };
      const at = (n: number) => (base + BigInt(n)).toString();
      // Strictly between 2^53+1 and 2^53+4: +2 and +3 only. As doubles, +1..+4 collapse.
      expect(
        await set(
          'and',
          { kind: 'number', op: 'gt', value: at(1) },
          { kind: 'number', op: 'lt', value: at(4) },
        ),
      ).to.equal(2 * per);
      expect(
        await set(
          'or',
          { kind: 'number', op: 'equals', value: at(1) },
          { kind: 'number', op: 'equals', value: at(3) },
        ),
      ).to.equal(2 * per);
      expect(
        await set(
          'or',
          { kind: 'number', op: 'lte', value: at(0) },
          { kind: 'number', op: 'gte', value: at(999) },
        ),
      ).to.equal(2 * per);
      expect(
        await set(
          'and',
          { kind: 'number', op: 'notEquals', value: at(5) },
          { kind: 'number', op: 'between', value: at(4), valueTo: at(6) },
        ),
      ).to.equal(2 * per);
      // The operands come back as they went in: plain JSON, digit for digit.
      expect(JSON.parse(JSON.stringify(grid.view.filters))).to.deep.equal({
        big: {
          kind: 'compound',
          join: 'and',
          conditions: [
            { kind: 'number', op: 'notEquals', value: at(5) },
            { kind: 'number', op: 'between', value: at(4), valueTo: at(6) },
          ],
        },
      });
      // An ordinary column in the same grid, in the Worker for large data.
      grid.filters = {
        small: {
          kind: 'compound',
          join: 'or',
          conditions: [
            { kind: 'number', op: 'lt', value: 10 },
            { kind: 'number', op: 'gte', value: 995 },
          ],
        },
      };
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(15 * per);
    });
  }

  it('edits both conditions and the join in the filter panel', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    grid.openColumnFilter('amount');
    let controls = conditionControls(grid);
    expect(controls.rows.length).to.equal(2);
    // Until there is a second condition, the join has nothing to join.
    expect(controls.join.hidden).to.equal(true);
    await enter(grid, controls.rows[0].op, 'gt');
    await enter(grid, controls.rows[0].inputs[0], '5');
    expect(grid.filters).to.deep.equal({ amount: { kind: 'number', op: 'gt', value: 5 } });

    await enter(grid, controls.rows[1].op, 'lte');
    // The second row gets its fields with its condition.
    controls = conditionControls(grid);
    expect(controls.join.hidden).to.equal(false);
    expect(controls.radios.map((radio) => radio.checked)).to.deep.equal([true, false]);
    // Half a second condition changes nothing yet.
    expect(grid.filters).to.deep.equal({ amount: { kind: 'number', op: 'gt', value: 5 } });
    await enter(grid, controls.rows[1].inputs[0], '20');
    expect(grid.filters).to.deep.equal({ amount: between });
    const amount = (row: Person) => row.amount as number;
    expect(sorted(grid.getRowIds())).to.deep.equal(
      sorted(ids(data, (row) => row.amount !== null && amount(row) > 5 && amount(row) <= 20)),
    );

    controls.radios[1].click();
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ amount: { ...between, join: 'or' } });
    await expect(grid).to.be.accessible();

    // Reopened, the panel shows what the model holds.
    grid.openColumnFilter('name');
    grid.openColumnFilter('amount');
    controls = conditionControls(grid);
    expect(controls.rows.map((row) => [row.op.value, row.inputs[0].value])).to.deep.equal([
      ['gt', '5'],
      ['lte', '20'],
    ]);
    expect(controls.radios.map((radio) => radio.checked)).to.deep.equal([false, true]);
    expect(controls.join.hidden).to.equal(false);

    // Removing the second condition leaves the single shape; "Clear" removes everything.
    await enter(grid, controls.rows[1].op, '');
    expect(grid.filters).to.deep.equal({ amount: { kind: 'number', op: 'gt', value: 5 } });
    expect(controls.join.hidden).to.equal(true);
    await enter(grid, controls.rows[1].op, 'blank');
    expect(grid.filters).to.deep.equal({
      amount: {
        kind: 'compound',
        join: 'or',
        conditions: [
          { kind: 'number', op: 'gt', value: 5 },
          { kind: 'number', op: 'blank' },
        ],
      },
    });
    const clear = [...(popup(grid) as HTMLElement).querySelectorAll('button')].find(
      (button) => button.textContent === 'Clear',
    ) as HTMLButtonElement;
    clear.click();
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({});
    expect(controls.rows[1].op.value).to.equal('');
    await wait(300);
    expect(grid.filters).to.deep.equal({});
  });
});
