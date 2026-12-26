import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridFilter,
  AeGridFilterEventDetail,
  AeGridFilters,
  AeGridRowsRequestEventDetail,
} from '../src/index';
import { mount, people, peopleColumns, root } from './helpers';
import type { Person } from './helpers';
import { keyPress } from './input';

const data = people(600);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ids = (rows: Person[], predicate: (row: Person) => boolean) =>
  rows.filter(predicate).map((row) => row.id);
const shown = (grid: AeGrid) => grid.getRowIds();
const sorted = (list: Array<string | number>) => [...list].sort();
const popup = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="popup"]');
const header = (grid: AeGrid, columnId: string) => grid.getCellElement(-1, columnId) as HTMLElement;
const options = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')];
const option = (grid: AeGrid, label: string) =>
  options(grid).find((el) => el.children[1].textContent === label) as HTMLElement;
const panel = (grid: AeGrid) => popup(grid) as HTMLElement;
const mode = (grid: AeGrid) => panel(grid).querySelector('select') as HTMLSelectElement;
const conditionPart = (grid: AeGrid) =>
  panel(grid).querySelector('.filter-condition') as HTMLElement;
const valuesPart = (grid: AeGrid) => panel(grid).querySelector('.filter-values') as HTMLElement;
const heads = (grid: AeGrid) => [
  ...panel(grid).querySelectorAll<HTMLElement>('[part="filter-part-head"]'),
];
const clearCondition = (grid: AeGrid) =>
  panel(grid).querySelector('button[aria-label="Clear the condition"]') as HTMLButtonElement;
const clearValues = (grid: AeGrid) =>
  panel(grid).querySelector('button[aria-label="Clear the values"]') as HTMLButtonElement;
const conditionOp = (grid: AeGrid) =>
  conditionPart(grid).querySelector('.filter-condition-row select') as HTMLSelectElement;
const conditionInput = (grid: AeGrid) =>
  conditionPart(grid).querySelector(
    '.filter-condition-row input:not([type="checkbox"])',
  ) as HTMLInputElement;

async function until(condition: () => boolean, timeout = 15000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting for a condition');
    await wait(10);
  }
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

const nameFilter: AeGridFilter = {
  kind: 'combined',
  condition: { kind: 'text', op: 'contains', value: 'a' },
  set: { kind: 'set', values: ['ada', 'grace', 'Bob', null] },
};
/** What `nameFilter` means, written out. */
const nameTest = (row: Person) =>
  (row.name ?? '').toLowerCase().includes('a') && ['ada', 'grace', 'Bob', null].includes(row.name);

describe('ae-grid combined column filter: a condition and a value list at once', () => {
  describe('as data', () => {
    it('keeps the rows that pass both parts, and reports both parts back', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const events: AeGridFilterEventDetail[] = [];
      grid.addEventListener('ae-grid-filter', (event) =>
        events.push((event as CustomEvent<AeGridFilterEventDetail>).detail),
      );
      grid.filters = { name: nameFilter };
      await grid.whenIdle();
      const expected = ids(data, nameTest);
      // The reference is not trivially everything or nothing.
      expect(expected.length).to.be.greaterThan(20);
      expect(expected.length).to.be.lessThan(
        ids(data, (row) => (row.name ?? '').includes('a')).length,
      );
      expect(shown(grid)).to.deep.equal(expected);
      expect(grid.filteredRowCount).to.equal(expected.length);
      expect(grid.filters).to.deep.equal({ name: nameFilter });
      expect(events.length).to.equal(1);
      expect(events[0].filters).to.deep.equal({ name: nameFilter });
      expect(events[0].rowCount).to.equal(expected.length);
    });

    it('works for numbers (two conditions and a list) and for dates', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const amounts = [...new Set(data.map((row) => row.amount))].filter(
        (value): value is number => value !== null && value % 2 === 0,
      );
      const amount: AeGridFilter = {
        kind: 'combined',
        condition: {
          kind: 'compound',
          join: 'or',
          conditions: [
            { kind: 'number', op: 'lt', value: 0 },
            { kind: 'number', op: 'gte', value: 20 },
          ],
        },
        set: { kind: 'set', values: amounts },
      };
      grid.filters = { amount };
      await grid.whenIdle();
      const byAmount = (row: Person) =>
        row.amount !== null && (row.amount < 0 || row.amount >= 20) && amounts.includes(row.amount);
      expect(ids(data, byAmount).length).to.be.greaterThan(10);
      expect(shown(grid)).to.deep.equal(ids(data, byAmount));
      expect(grid.filters.amount).to.deep.equal(amount);

      const days = [...new Set(data.map((row) => row.joined))].filter((_, i) => i % 3 === 0);
      const joined: AeGridFilter = {
        kind: 'combined',
        condition: { kind: 'date', op: 'after', value: '2024-04-01' },
        set: { kind: 'set', values: days },
      };
      grid.filters = { joined };
      await grid.whenIdle();
      const byDate = (row: Person) =>
        row.joined !== null && row.joined > '2024-04-01' && days.includes(row.joined);
      expect(ids(data, byDate).length).to.be.greaterThan(20);
      expect(shown(grid)).to.deep.equal(ids(data, byDate));
      // Both columns at once, with the quick filter and a sort.
      grid.filters = { amount, name: nameFilter };
      grid.quickFilter = 'o';
      grid.sort = [{ column: 'amount', direction: 'desc' }];
      await grid.whenIdle();
      const quick = (row: Person) =>
        Object.values(row).some((value) =>
          String(value ?? '')
            .toLowerCase()
            .includes('o'),
        );
      expect(sorted(shown(grid))).to.deep.equal(
        sorted(ids(data, (row) => byAmount(row) && nameTest(row) && quick(row))),
      );
    });

    it('a filter of one part is that part, so removing a part keeps the other', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const { condition, set } = nameFilter as Extract<AeGridFilter, { kind: 'combined' }>;
      grid.filters = { name: { kind: 'combined', condition } as never };
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({ name: condition });
      expect(shown(grid)).to.deep.equal(
        ids(data, (row) => (row.name ?? '').toLowerCase().includes('a')),
      );
      grid.filters = { name: { kind: 'combined', set, condition: null } as never };
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({ name: set });
      expect(shown(grid)).to.deep.equal(
        ids(data, (row) => ['ada', 'grace', 'Bob', null].includes(row.name)),
      );
      // From both to one: assign the part that stays.
      grid.filters = { name: nameFilter };
      await grid.whenIdle();
      grid.filters = { name: (grid.filters.name as typeof nameFilter & { set: AeGridFilter }).set };
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({ name: set });
    });

    it('reads a compound that holds a value list as the combined filter', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.filters = {
        amount: {
          kind: 'compound',
          join: 'and',
          conditions: [
            { kind: 'number', op: 'gt', value: 0 },
            { kind: 'set', values: [5, 10.5, 39] },
            { kind: 'number', op: 'lt', value: 30 },
          ],
        } as never,
      };
      await grid.whenIdle();
      expect(grid.filters.amount).to.deep.equal({
        kind: 'combined',
        condition: {
          kind: 'compound',
          join: 'and',
          conditions: [
            { kind: 'number', op: 'gt', value: 0 },
            { kind: 'number', op: 'lt', value: 30 },
          ],
        },
        set: { kind: 'set', values: [5, 10.5, 39] },
      });
      expect(shown(grid)).to.deep.equal(
        ids(data, (row) => row.amount === 5 || row.amount === 10.5),
      );
    });

    it('takes top N as its condition: the N largest among the listed values', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const cities = ['Oslo', 'Lima'];
      grid.filters = {
        city: { kind: 'set', values: cities },
        amount: {
          kind: 'combined',
          condition: { kind: 'number', op: 'top', value: 7 },
          set: {
            kind: 'set',
            values: data.map((row) => row.amount).filter((v) => v !== null && v < 30),
          },
        },
      };
      await grid.whenIdle();
      const pool = data.filter(
        (row) => cities.includes(row.city) && row.amount !== null && row.amount < 30,
      );
      const values = pool.map((row) => row.amount as number).sort((a, b) => b - a);
      const cut = values[6];
      expect(shown(grid)).to.deep.equal(
        pool.filter((row) => (row.amount as number) >= cut).map((row) => row.id),
      );
    });

    it('round-trips through the view as JSON', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.filters = { name: nameFilter, city: { kind: 'set', values: ['Oslo', 'Pune'] } };
      grid.sort = [{ column: 'id', direction: 'desc' }];
      await grid.whenIdle();
      const saved = JSON.parse(JSON.stringify(grid.view)) as { filters: AeGridFilters };
      expect(saved.filters.name).to.deep.equal(nameFilter);
      const other = await mount({ columns: peopleColumns, data, rowId: 'id' });
      other.view = saved;
      await other.whenIdle();
      expect(other.filters).to.deep.equal(grid.filters);
      expect(shown(other)).to.deep.equal(shown(grid));
      expect(shown(other).length).to.equal(
        ids(data, (row) => nameTest(row) && ['Oslo', 'Pune'].includes(row.city)).length,
      );
      expect(other.view).to.deep.equal(grid.view);
    });

    it('answers hostile input with no rows and a warning, never with a throw', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const cyclic: Record<string, unknown> = { kind: 'combined' };
      cyclic.condition = cyclic;
      cyclic.set = cyclic;
      const hostile: unknown[] = [
        { kind: 'combined' },
        { kind: 'combined', condition: 5, set: { kind: 'set', values: ['ada'] } },
        {
          kind: 'combined',
          condition: { kind: 'text', op: 'nope', value: 'a' },
          set: { kind: 'set', values: [] },
        },
        { kind: 'combined', condition: { kind: 'text', op: 'contains', value: 'a' }, set: 'ada' },
        {
          kind: 'combined',
          condition: { kind: 'text', op: 'contains', value: 'a' },
          set: { values: 7 },
        },
        {
          kind: 'combined',
          condition: { kind: 'set', values: ['ada'] },
          set: { kind: 'set', values: ['ada'] },
        },
        { kind: 'combined', condition: nameFilter, set: { kind: 'set', values: ['ada'] } },
        cyclic,
        {
          kind: 'combined',
          condition: {
            kind: 'compound',
            join: 'and',
            conditions: [
              { kind: 'number', op: 'top', value: 3 },
              { kind: 'number', op: 'gt', value: 3 },
            ],
          },
          set: { kind: 'set', values: [1] },
        },
        {
          kind: 'compound',
          join: 'or',
          conditions: [
            { kind: 'text', op: 'contains', value: 'a' },
            { kind: 'set', values: ['ada'] },
          ],
        },
      ];
      // The grid says a warning once, so the lines are counted over all of them.
      const said = await warnings(async () => {
        for (const filter of hostile) {
          grid.filters = { name: filter as AeGridFilter };
          await grid.whenIdle();
          expect(grid.filters, filter === cyclic ? 'cyclic' : JSON.stringify(filter)).to.deep.equal(
            { name: { kind: 'invalid' } },
          );
          expect(grid.rowCount).to.equal(0);
          grid.filters = {};
          await grid.whenIdle();
          expect(grid.rowCount).to.equal(data.length);
        }
      });
      expect(said.length).to.be.greaterThan(0);
      expect(said.every((line) => line.includes('not a valid filter'))).to.equal(true);
      // A list longer than the cap is cut, and markup in values is text.
      const many = Array.from({ length: 10_050 }, (_, i) => `v${i}`);
      many[0] = '<img src=x onerror=alert(1)>';
      const seen = await warnings(async () => {
        grid.filters = {
          name: {
            kind: 'combined',
            condition: { kind: 'text', op: 'notBlank' },
            set: { kind: 'set', values: many },
          },
        };
        await grid.whenIdle();
      });
      const kept = grid.filters.name as Extract<AeGridFilter, { kind: 'combined' }>;
      expect(kept.set.values.length).to.equal(10_000);
      expect(seen.some((line) => line.includes('only the first 10000 set values'))).to.equal(true);
      expect(grid.rowCount).to.equal(0);
      grid.openColumnFilter('name');
      await grid.whenIdle();
      expect(root(grid).querySelector('img')).to.equal(null);
    });

    it('compares integers beyond 2^53 exactly in the condition part', async () => {
      const base = 9007199254740993n;
      const rows = Array.from({ length: 40 }, (_, i) => ({
        id: i,
        big: (base + BigInt(i)).toString(),
      }));
      const grid = await mount({
        columns: [
          { id: 'id', type: 'number' },
          { id: 'big', type: 'number' },
        ],
        data: rows,
        rowId: 'id',
      });
      grid.filters = {
        id: {
          kind: 'combined',
          condition: { kind: 'number', op: 'gte', value: 10 },
          set: { kind: 'set', values: [3, 10, 11, 12, 30] },
        },
        big: { kind: 'number', op: 'lte', value: (base + 11n).toString() },
      };
      await grid.whenIdle();
      expect(shown(grid)).to.deep.equal([10, 11]);
    });

    it('gives the same rows in the Worker (60,000 rows) as a reference', async function () {
      this.timeout(30000);
      const rowCount = 60_000;
      const a = new Float64Array(rowCount);
      const b: string[] = [];
      for (let i = 0; i < rowCount; i++) {
        a[i] = (Math.imul(i + 1, 2654435761) >>> 0) % 1000;
        b.push(`k${(Math.imul(i + 7, 40503) >>> 0) % 37}`);
      }
      const grid = await mount({
        columns: [{ id: 'a', type: 'number' }, { id: 'b' }],
        data: { columns: { a, b }, rowCount },
      });
      const list = [5, 250, 251, 600, 601, 999];
      const keys = ['k1', 'k11', 'k21', 'k3'];
      grid.filters = {
        a: {
          kind: 'combined',
          condition: { kind: 'number', op: 'between', value: 200, valueTo: 700 },
          set: { kind: 'set', values: list },
        },
        b: {
          kind: 'combined',
          condition: { kind: 'text', op: 'endsWith', value: '1' },
          set: { kind: 'set', values: keys },
        },
      };
      await grid.whenIdle();
      const expected: number[] = [];
      for (let i = 0; i < rowCount; i++) {
        if (
          a[i] >= 200 &&
          a[i] <= 700 &&
          list.includes(a[i]) &&
          b[i].endsWith('1') &&
          keys.includes(b[i])
        ) {
          expected.push(i);
        }
      }
      expect(expected.length).to.be.greaterThan(5);
      expect(grid.getRowIds()).to.deep.equal(expected);
    });
  });

  describe('in the filter panel', () => {
    it('offers "Condition and values", shows both parts, and each part keeps the other', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.openColumnFilter('name');
      await grid.whenIdle();
      expect(
        [...mode(grid).options].map((entry) => [entry.value, entry.textContent]),
      ).to.deep.equal([
        ['condition', 'Condition'],
        ['values', 'Values'],
        ['both', 'Condition and values'],
      ]);
      expect(mode(grid).value).to.equal('condition');
      expect(valuesPart(grid).hidden).to.equal(true);
      expect(heads(grid).length).to.equal(0);
      await enter(grid, mode(grid), 'both');
      await until(() => options(grid).length > 0);
      expect(conditionPart(grid).hidden).to.equal(false);
      expect(valuesPart(grid).hidden).to.equal(false);
      expect(heads(grid).map((head) => head.firstElementChild?.textContent)).to.deep.equal([
        'Condition',
        'Values',
      ]);
      // Nothing to clear yet.
      expect(clearCondition(grid).disabled).to.equal(true);
      expect(clearValues(grid).disabled).to.equal(true);

      // The condition first, then the list: beside a condition the list holds what it keeps.
      const labels = () => options(grid).map((el) => el.children[1].textContent);
      expect(labels()).to.include.members(['Ada', 'zoe', 'Linus', '(Blanks)']);
      await enter(grid, conditionInput(grid), 'a');
      expect(grid.filters.name).to.deep.equal({ kind: 'text', op: 'contains', value: 'a' });
      const withA = [...new Set(data.map((row) => row.name))].filter(
        (name): name is string => name !== null && name.toLowerCase().includes('a'),
      );
      await until(() => labels().length === withA.length);
      expect(labels()).to.have.members(withA);
      expect(options(grid).every((el) => el.getAttribute('aria-selected') === 'true')).to.equal(
        true,
      );
      option(grid, 'Ada').click();
      await grid.whenIdle();
      const listed = withA.filter((name) => name !== 'Ada');
      const first = grid.filters.name as Extract<AeGridFilter, { kind: 'combined' }>;
      expect(first.kind).to.equal('combined');
      expect(first.condition).to.deep.equal({ kind: 'text', op: 'contains', value: 'a' });
      expect(first.set.kind).to.equal('set');
      expect(first.set.values).to.have.members(listed);
      expect(first.set.values.length).to.equal(listed.length);
      expect(shown(grid)).to.deep.equal(ids(data, (row) => listed.includes(row.name as string)));
      // A check in the list does not load the list again.
      expect(labels()).to.have.members(withA);
      expect(clearCondition(grid).disabled).to.equal(false);
      expect(clearValues(grid).disabled).to.equal(false);
      // Changing the condition keeps the list.
      await enter(grid, conditionOp(grid), 'startsWith');
      await enter(grid, conditionInput(grid), 'g');
      expect(grid.filters.name).to.deep.equal({
        kind: 'combined',
        condition: { kind: 'text', op: 'startsWith', value: 'g' },
        set: first.set,
      });
      expect(shown(grid)).to.deep.equal(ids(data, (row) => row.name === 'grace'));
      // The list follows the condition; the checked values stay listed although no row has them.
      await until(() => labels().length === listed.length);
      expect(labels()).to.have.members(listed);
      expect(option(grid, 'grace').getAttribute('aria-selected')).to.equal('true');
      // Changing the list keeps the condition.
      option(grid, 'grace').click();
      await grid.whenIdle();
      expect((grid.filters.name as { condition: unknown }).condition).to.deep.equal({
        kind: 'text',
        op: 'startsWith',
        value: 'g',
      });
      expect(grid.rowCount).to.equal(0);
      await expect(grid).to.be.accessible();
    });

    it('clears one part and keeps the other', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const { condition, set } = nameFilter as Extract<AeGridFilter, { kind: 'combined' }>;
      grid.filters = { name: nameFilter };
      await grid.whenIdle();
      grid.openColumnFilter('name');
      await until(() => options(grid).length > 0);
      // A filter with both parts opens with both parts.
      expect(mode(grid).value).to.equal('both');
      expect(conditionInput(grid).value).to.equal('a');
      expect(option(grid, 'ada').getAttribute('aria-selected')).to.equal('true');
      // The condition narrows the list; the checked values are listed whatever it says.
      const label = (el: HTMLElement) => el.children[1].textContent;
      expect(options(grid).map(label)).to.include.members(['Bob', '(Blanks)', 'Ada']);
      expect(options(grid).map(label)).to.not.include('zoe');
      expect(option(grid, 'Bob').getAttribute('aria-selected')).to.equal('true');
      expect(option(grid, 'Ada').getAttribute('aria-selected')).to.equal('false');
      clearCondition(grid).click();
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({ name: set });
      expect(conditionInput(grid).value).to.equal('');
      // Without the condition every value of the column is offered again.
      await until(() => options(grid).map(label).includes('zoe'));
      expect(option(grid, 'zoe').getAttribute('aria-selected')).to.equal('false');
      expect(option(grid, 'ada').getAttribute('aria-selected')).to.equal('true');
      expect(clearCondition(grid).disabled).to.equal(true);
      expect(shown(grid)).to.deep.equal(ids(data, (row) => set.values.includes(row.name)));

      grid.filters = { name: nameFilter };
      await grid.whenIdle();
      grid.closePopups();
      grid.openColumnFilter('name');
      await until(() => options(grid).length > 0);
      clearValues(grid).click();
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({ name: condition });
      expect(conditionInput(grid).value).to.equal('a');
      // Every value is checked again: no list.
      expect(options(grid).every((el) => el.getAttribute('aria-selected') === 'true')).to.equal(
        true,
      );
      expect(clearValues(grid).disabled).to.equal(true);
      // The panel's own Clear removes what is left.
      const clear = [...panel(grid).querySelectorAll('button')].find(
        (button) => button.textContent === 'Clear' && !button.hasAttribute('aria-label'),
      ) as HTMLButtonElement;
      clear.click();
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({});
      expect(grid.rowCount).to.equal(data.length);
    });

    it('showing one part of a filter with two keeps that part only', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const { condition, set } = nameFilter as Extract<AeGridFilter, { kind: 'combined' }>;
      grid.filters = { name: nameFilter };
      await grid.whenIdle();
      grid.openColumnFilter('name');
      await until(() => options(grid).length > 0);
      await enter(grid, mode(grid), 'condition');
      expect(grid.filters).to.deep.equal({ name: condition });
      expect(valuesPart(grid).hidden).to.equal(true);
      grid.filters = { name: nameFilter };
      await grid.whenIdle();
      grid.closePopups();
      grid.openColumnFilter('name');
      await until(() => options(grid).length > 0);
      await enter(grid, mode(grid), 'values');
      expect(grid.filters).to.deep.equal({ name: set });
      expect(conditionPart(grid).hidden).to.equal(true);
    });

    it('starts with both parts for a column that asks for it, and ignores a wrong filterMode', async () => {
      const columns = peopleColumns.map((col) =>
        col.id === 'city'
          ? { ...col, filterMode: 'both' }
          : col.id === 'name'
            ? { ...col, filterMode: 'values' }
            : col,
      );
      const grid = await mount({ columns, data, rowId: 'id' });
      grid.openColumnFilter('city');
      await until(() => options(grid).length > 0);
      expect(mode(grid).value).to.equal('both');
      expect(conditionPart(grid).hidden).to.equal(false);
      expect(valuesPart(grid).hidden).to.equal(false);
      grid.closePopups();
      grid.openColumnFilter('name');
      await until(() => options(grid).length > 0);
      expect(mode(grid).value).to.equal('values');
      grid.closePopups();
      const seen = await warnings(async () => {
        grid.columns = peopleColumns.map((col) =>
          col.id === 'city' ? { ...col, filterMode: '<b>' as never } : col,
        );
        await grid.whenIdle();
      });
      expect(seen.some((line) => line.includes('filterMode must be'))).to.equal(true);
      grid.openColumnFilter('city');
      await grid.whenIdle();
      expect(mode(grid).value).to.equal('condition');
    });

    it('describes both parts in the header, the filter row and the side bar', async () => {
      const grid = await mount(
        {
          columns: peopleColumns,
          data,
          rowId: 'id',
          filterRow: true,
          sideBar: { open: 'filters' },
        },
        { width: 1100, height: 500 },
      );
      grid.filters = { name: nameFilter };
      await grid.whenIdle();
      await wait(0);
      const text = 'contains "a" and 4 values selected';
      const described = root(grid).getElementById(
        header(grid, 'name').getAttribute('aria-describedby') as string,
      ) as HTMLElement;
      expect(described.textContent).to.contain(text);
      // The filter row shows it in words; its button opens the panel, which has both parts.
      const summary = header(grid, 'name').querySelector('[part="filter-summary"]') as HTMLElement;
      expect(summary.textContent).to.equal(text);
      const head = [...root(grid).querySelectorAll<HTMLElement>('[part="side-section-head"]')].find(
        (el) => el.querySelector('.option-label')?.textContent === 'Name',
      ) as HTMLElement;
      expect(head.getAttribute('aria-label')).to.equal(`Name, filtered: ${text}`);
      head.click();
      await grid.whenIdle();
      await until(() => options(grid).length > 0);
      const section = head.closest('[part="side-section"]') as HTMLElement;
      expect((section.querySelector('select') as HTMLSelectElement).value).to.equal('both');
      await expect(grid).to.be.accessible();
    });

    it('is worked with the keyboard, and focus stays in the panel', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      grid.filters = { name: nameFilter };
      await grid.whenIdle();
      grid.focusCell(-1, 'name');
      grid.openColumnFilter('name');
      await until(() => options(grid).length > 0);
      expect(root(grid).activeElement === mode(grid)).to.equal(true);
      await keyPress('Tab');
      expect(root(grid).activeElement === clearCondition(grid)).to.equal(true);
      await keyPress('Enter');
      await grid.whenIdle();
      expect(grid.filters.name).to.deep.equal(
        (nameFilter as Extract<AeGridFilter, { kind: 'combined' }>).set,
      );
      // The button is disabled now; focus went to the condition it cleared.
      expect(root(grid).activeElement === conditionOp(grid)).to.equal(true);
      await keyPress('Escape');
      await grid.whenIdle();
      expect(popup(grid) === null).to.equal(true);
      expect(root(grid).activeElement === header(grid, 'name')).to.equal(true);
    });
  });

  describe('with other features', () => {
    it('groups, counts and exports the rows it keeps', async () => {
      const grid = await mount({
        columns: peopleColumns,
        data,
        rowId: 'id',
        group: [{ column: 'city' }],
        filters: { name: nameFilter },
      });
      await grid.whenIdle();
      const kept = data.filter(nameTest);
      const counts = new Map<string, number>();
      for (const row of kept) counts.set(row.city, (counts.get(row.city) ?? 0) + 1);
      const groups: Array<[string, number]> = [];
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i);
        if (info && info.kind === 'group')
          groups.push([info.group.key as string, info.group.count]);
      }
      expect(groups).to.deep.equal([...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
      const csv = await (await grid.exportCsv({ columns: ['id'] })).text();
      expect(sorted(csv.trim().split(/\r?\n/).slice(1))).to.deep.equal(
        sorted(kept.map((row) => row.id)),
      );
    });

    it('is not a condition of the advanced filter, and a server gets it as it is', async () => {
      const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
      const seen = await warnings(async () => {
        grid.advancedFilter = { column: 'name', ...nameFilter } as never;
        await grid.whenIdle();
      });
      expect(grid.rowCount).to.equal(0);
      expect(seen.length).to.be.greaterThan(0);

      const served = await mount({
        columns: peopleColumns,
        rowId: 'id',
        remote: { rowCount: 100 },
      });
      const requests: AeGridRowsRequestEventDetail[] = [];
      served.addEventListener('ae-grid-rows-request', (event) =>
        requests.push((event as CustomEvent<AeGridRowsRequestEventDetail>).detail),
      );
      served.filters = { name: nameFilter };
      await served.whenIdle();
      await until(() => requests.length > 0);
      expect(requests.length).to.be.greaterThan(0);
      expect(requests[requests.length - 1].filters).to.deep.equal({ name: nameFilter });
    });
  });
});
