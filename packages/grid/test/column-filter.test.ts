import { expect, fixture, html } from '@open-wc/testing';
import type { AeGrid, AeGridFilter, AeGridFilters } from '../src/index';
import {
  cell,
  headerCells,
  mount,
  people,
  peopleColumns,
  press,
  root,
  rows,
  viewport,
} from './helpers';
import type { Person } from './helpers';

const data = people(600);
const ids = (predicate: (row: Person) => boolean) => data.filter(predicate).map((row) => row.id);
const collator = new Intl.Collator(undefined, { numeric: true });

const popup = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="popup"]');
const header = (grid: AeGrid, columnId: string) => grid.getCellElement(-1, columnId) as HTMLElement;
const options = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')];
const optionTexts = (grid: AeGrid) =>
  options(grid).map((el) => [el.children[1].textContent, el.children[2].textContent]);
const option = (grid: AeGrid, label: string) =>
  options(grid).find((el) => el.children[1].textContent === label) as HTMLElement;
const selects = (grid: AeGrid) => [...(popup(grid) as HTMLElement).querySelectorAll('select')];
const inputs = (grid: AeGrid, type: string) => [
  ...(popup(grid) as HTMLElement).querySelectorAll<HTMLInputElement>(`input[type="${type}"]`),
];
const filterInput = (grid: AeGrid, columnId: string) =>
  header(grid, columnId).querySelector('[part="filter-input"]') as HTMLInputElement;
const indicator = (grid: AeGrid, columnId: string) =>
  header(grid, columnId).querySelector('[part="filter-indicator"]') as HTMLElement;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean, timeout = 15000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting for a condition');
    await wait(10);
  }
}

/** Set a control's value the way typing and leaving the field does. */
async function enter(grid: AeGrid, control: HTMLInputElement | HTMLSelectElement, value: string) {
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
  await grid.whenIdle();
}

async function openValues(grid: AeGrid, columnId: string): Promise<void> {
  grid.openColumnFilter(columnId);
  const mode = selects(grid)[0];
  if (mode && mode.value !== 'values') await enter(grid, mode, 'values');
  await until(() => options(grid).length > 0);
}

/** Reference for a set-filter list: [label, count] in the order the panel shows. */
function counted(values: Array<string | null>): Array<[string, string]> {
  const counts = new Map<string, number>();
  let blanks = 0;
  for (const value of values) {
    if (value === null) blanks++;
    else counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const list = [...counts].sort((a, b) => collator.compare(a[0], b[0]) || (a[0] < b[0] ? -1 : 1));
  const out = list.map(([label, count]): [string, string] => [label, String(count)]);
  if (blanks) out.unshift(['(Blanks)', String(blanks)]);
  return out;
}

describe('ae-grid filter panel', () => {
  it('edits a text filter as the JSON model, with a header mark and description', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    const events: Array<{ filters: AeGridFilters; source: string; rowCount: number }> = [];
    grid.addEventListener('ae-grid-filter', (event) => events.push((event as CustomEvent).detail));
    expect(indicator(grid, 'name').hidden).to.equal(true);

    grid.focusCell(-1, 'name');
    press(grid, 'ArrowDown', { altKey: true });
    [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((el) => el.textContent === 'Filter…')
      ?.click();
    const dialog = popup(grid) as HTMLElement;
    expect(dialog.getAttribute('role')).to.equal('dialog');
    expect(dialog.getAttribute('aria-label')).to.equal('Filter: Name');
    const [mode, op] = selects(grid);
    expect(root(grid).activeElement).to.equal(mode);
    expect(mode.value).to.equal('condition');
    expect([...op.options].map((entry) => entry.value)).to.deep.equal([
      'contains',
      'notContains',
      'equals',
      'notEquals',
      'startsWith',
      'endsWith',
      'blank',
      'notBlank',
    ]);
    const [value] = inputs(grid, 'text');

    // Typing applies after a pause; Enter applies at once.
    value.value = 'a';
    value.dispatchEvent(new Event('input', { bubbles: true }));
    expect(grid.filters).to.deep.equal({});
    await wait(350);
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ name: { kind: 'text', op: 'contains', value: 'a' } });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => !!row.name?.toLowerCase().includes('a')));
    expect(events[0]).to.deep.include({ source: 'user', rowCount: grid.rowCount });
    value.value = 'ad';
    value.dispatchEvent(new Event('input', { bubbles: true }));
    value.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.filters.name).to.deep.equal({ kind: 'text', op: 'contains', value: 'ad' });

    await enter(grid, op, 'startsWith');
    const matchCase = inputs(grid, 'checkbox')[0];
    matchCase.click();
    await grid.whenIdle();
    expect(grid.filters.name).to.deep.equal({
      kind: 'text',
      op: 'startsWith',
      value: 'ad',
      caseSensitive: true,
    });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => !!row.name?.startsWith('ad')));
    // The grid's keys do not act on what is typed in the panel.
    value.focus();
    expect(press(grid, 'Home')).to.equal(true);
    expect(press(grid, ' ')).to.equal(true);
    expect(grid.sort).to.deep.equal([]);

    const name = header(grid, 'name');
    expect(indicator(grid, 'name').hidden).to.equal(false);
    expect(indicator(grid, 'name').getBoundingClientRect().width).to.be.greaterThan(4);
    expect(name.hasAttribute('data-filtered')).to.equal(true);
    const description = root(grid).getElementById(name.getAttribute('aria-describedby') as string);
    expect(description?.textContent).to.equal('Filtered: starts with "ad"');
    await expect(grid).to.be.accessible();

    await enter(grid, op, 'blank');
    expect(value.closest('label')?.hidden).to.equal(true);
    expect(grid.filters.name).to.deep.equal({ kind: 'text', op: 'blank' });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.name === null));
    expect(description?.textContent).to.equal('Filtered: is blank');

    // Clear removes the filter and resets the controls; the panel stays open.
    [...dialog.querySelectorAll('button')].find((el) => el.textContent === 'Clear')?.click();
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({});
    expect(grid.rowCount).to.equal(600);
    expect(op.value).to.equal('contains');
    expect(indicator(grid, 'name').hidden).to.equal(true);
    expect(name.hasAttribute('aria-describedby')).to.equal(false);
    expect(popup(grid)).to.equal(dialog);

    press(grid, 'Escape');
    expect(popup(grid)).to.equal(null);
    expect(root(grid).activeElement).to.equal(name);
    expect(name.textContent).to.equal('Name');
  });

  it('edits number and date filters and shows an existing filter', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data,
      rowId: 'id',
      filters: { amount: { kind: 'number', op: 'gte', value: 20 } },
    });
    // F2 on a header opens its filter when there is no filter row.
    grid.focusCell(-1, 'amount');
    press(grid, 'F2');
    let [, op] = selects(grid);
    let [from, to] = inputs(grid, 'number');
    expect(op.value).to.equal('gte');
    expect(from.value).to.equal('20');
    expect(to.closest('label')?.hidden).to.equal(true);
    await enter(grid, op, 'between');
    expect(to.closest('label')?.hidden).to.equal(false);
    // Incomplete: the old filter stays until both bounds are there.
    expect(grid.filters.amount).to.deep.equal({ kind: 'number', op: 'gte', value: 20 });
    await enter(grid, to, '5.5');
    expect(grid.filters.amount).to.deep.equal({
      kind: 'number',
      op: 'between',
      value: 5.5,
      valueTo: 20,
    });
    expect(grid.getRowIds()).to.deep.equal(
      ids((row) => row.amount !== null && row.amount >= 5.5 && row.amount <= 20),
    );
    await enter(grid, op, 'lt');
    await enter(grid, from, '-3');
    expect(grid.filters.amount).to.deep.equal({ kind: 'number', op: 'lt', value: -3 });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.amount !== null && row.amount < -3));
    await enter(grid, from, '');
    expect(grid.filters).to.deep.equal({});

    grid.openColumnFilter('joined');
    expect(popup(grid)?.getAttribute('aria-label')).to.equal('Filter: Joined');
    [, op] = selects(grid);
    [from, to] = inputs(grid, 'date');
    expect([...op.options].map((entry) => entry.value)).to.deep.equal([
      'equals',
      'notEquals',
      'before',
      'after',
      'between',
      'blank',
      'notBlank',
    ]);
    await enter(grid, op, 'before');
    await enter(grid, from, '2024-03-05');
    expect(grid.filters.joined).to.deep.equal({ kind: 'date', op: 'before', value: '2024-03-05' });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => !!row.joined && row.joined < '2024-03-05'));
    await enter(grid, op, 'after');
    expect(grid.getRowIds()).to.deep.equal(ids((row) => !!row.joined && row.joined > '2024-03-05'));
    await enter(grid, op, 'between');
    await enter(grid, to, '2024-01-15');
    expect(grid.filters.joined).to.deep.equal({
      kind: 'date',
      op: 'between',
      value: '2024-01-15',
      valueTo: '2024-03-05',
    });
    expect(grid.getRowIds()).to.deep.equal(
      ids((row) => !!row.joined && row.joined >= '2024-01-15' && row.joined <= '2024-03-05'),
    );
    expect(
      root(grid).getElementById(header(grid, 'joined').getAttribute('aria-describedby') as string)
        ?.textContent,
    ).to.equal('Filtered: between 2024-01-15 and 2024-03-05');
    await expect(grid).to.be.accessible();
    // Reopening shows the filter that is set.
    grid.closePopups();
    grid.openColumnFilter('joined');
    expect(selects(grid)[1].value).to.equal('between');
    expect(inputs(grid, 'date').map((el) => el.value)).to.deep.equal(['2024-01-15', '2024-03-05']);
  });

  it('lists distinct values with counts for a set filter', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    await openValues(grid, 'name');
    const dialog = popup(grid) as HTMLElement;
    const list = dialog.querySelector('[role="listbox"]') as HTMLElement;
    expect(list.getAttribute('aria-label')).to.equal('Values');
    const expected = counted(data.map((row) => row.name));
    list.scrollTop = 0;
    const seen = new Map<string, string>();
    // The list is virtualized: read it page by page.
    for (let top = 0; top < expected.length * 28; top += 112) {
      list.scrollTop = top;
      list.dispatchEvent(new Event('scroll'));
      for (const [label, count] of optionTexts(grid)) seen.set(label as string, count as string);
    }
    expect([...seen]).to.deep.equal(expected);
    list.scrollTop = 0;
    list.dispatchEvent(new Event('scroll'));
    // Nothing is filtered yet: every value is checked.
    expect(options(grid).every((el) => el.getAttribute('aria-selected') === 'true')).to.equal(true);
    expect(dialog.querySelector('[part="popup-note"]')?.hasAttribute('hidden')).to.equal(true);
    await expect(grid).to.be.accessible();

    option(grid, 'ada').click();
    await grid.whenIdle();
    const kept = expected.map(([label]) => (label === '(Blanks)' ? null : label));
    expect(grid.filters).to.deep.equal({
      name: { kind: 'set', values: kept.filter((value) => value !== 'ada') },
    });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.name !== 'ada'));
    option(grid, '(Blanks)').click();
    await grid.whenIdle();
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.name !== 'ada' && row.name !== null));

    // Search narrows the list; "select all" then acts on the results only.
    const search = inputs(grid, 'search')[0];
    search.value = 'B';
    search.dispatchEvent(new Event('input'));
    expect(optionTexts(grid).map(([label]) => label)).to.deep.equal(['(Blanks)', 'bob', 'Bob']);
    const all = inputs(grid, 'checkbox').find((el) => !el.closest('[hidden]')) as HTMLInputElement;
    expect(all.indeterminate).to.equal(true);
    all.click();
    all.click();
    await grid.whenIdle();
    expect(grid.getRowIds()).to.deep.equal(
      ids((row) => row.name !== 'ada' && row.name !== null && row.name?.toLowerCase() !== 'bob'),
    );
    // Checking everything again is the same as no filter.
    search.value = '';
    search.dispatchEvent(new Event('input'));
    all.click();
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({});
    // Nothing checked keeps nothing.
    all.click();
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ name: { kind: 'set', values: [] } });
    expect(grid.rowCount).to.equal(0);
    list.focus();
    press(grid, 'a', { ctrlKey: true });
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({});
  });

  it('builds set filters for number, date and boolean columns and preselects an existing one', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data,
      rowId: 'id',
      filters: { city: { kind: 'set', values: ['Oslo', 'Pune', 'Nowhere'] } },
    });
    grid.openColumnFilter('city');
    await until(() => options(grid).length > 0);
    expect(selects(grid)[0].value).to.equal('values');
    expect(optionTexts(grid)).to.deep.equal(counted(data.map((row) => row.city)));
    expect(options(grid).map((el) => el.getAttribute('aria-selected'))).to.deep.equal([
      'false',
      'false',
      'true',
      'true',
    ]);
    option(grid, 'Lima').click();
    await grid.whenIdle();
    // The value that is not in the data is dropped when the filter is rewritten.
    expect(grid.filters.city).to.deep.equal({ kind: 'set', values: ['Lima', 'Oslo', 'Pune'] });

    // Booleans have only values: no condition mode.
    grid.filters = {};
    grid.openColumnFilter('active');
    await until(() => options(grid).length > 0);
    expect(selects(grid).length).to.equal(0);
    expect(optionTexts(grid)).to.deep.equal([
      ['(Blanks)', String(data.filter((row) => row.active === null).length)],
      ['false', String(data.filter((row) => row.active === false).length)],
      ['true', String(data.filter((row) => row.active === true).length)],
    ]);
    option(grid, 'false').click();
    await grid.whenIdle();
    expect(grid.filters.active).to.deep.equal({ kind: 'set', values: [null, true] });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.active !== false));

    grid.filters = {};
    await openValues(grid, 'amount');
    const amounts = [...new Set(data.map((row) => row.amount).filter((v) => v !== null))].sort(
      (a, b) => (a as number) - (b as number),
    ) as number[];
    expect(optionTexts(grid)[1][0]).to.equal(String(amounts[0]));
    option(grid, String(amounts[0])).click();
    await grid.whenIdle();
    expect(grid.filters.amount).to.deep.equal({ kind: 'set', values: [null, ...amounts.slice(1)] });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.amount !== amounts[0]));

    grid.filters = {};
    await openValues(grid, 'joined');
    // Dates are listed as formatted text and filtered by their instant.
    const first = optionTexts(grid)[1][0] as string;
    const days = [...new Set(data.map((row) => row.joined).filter(Boolean))].sort() as string[];
    expect(first).to.equal(
      new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(Date.parse(days[0])),
    );
    option(grid, first).click();
    await grid.whenIdle();
    const filter = grid.filters.joined as Extract<AeGridFilter, { kind: 'set' }>;
    expect(filter.values.slice(0, 2)).to.deep.equal([null, Date.parse(days[1])]);
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.joined !== days[0]));
  });

  it('counts the values of 1,000,000 rows off the main thread and caps the list', async function () {
    this.timeout(60000);
    const rowCount = 1_000_000;
    const few = new Float64Array(rowCount);
    const many = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) {
      few[i] = i % 97 === 0 ? NaN : i % 7;
      many[i] = (Math.imul(i + 1, 2654435761) >>> 0) % 50000;
    }
    const grid = await mount({
      columns: [
        { id: 'few', type: 'number', width: 120 },
        { id: 'many', type: 'number', width: 120 },
      ],
      data: { columns: { few, many }, rowCount },
    });
    const reference = new Map<number, number>();
    let blanks = 0;
    for (let i = 0; i < rowCount; i++) {
      if (few[i] !== few[i]) blanks++;
      else reference.set(few[i], (reference.get(few[i]) ?? 0) + 1);
    }
    const format = new Intl.NumberFormat();
    await openValues(grid, 'few');
    expect(optionTexts(grid)).to.deep.equal([
      ['(Blanks)', format.format(blanks)],
      ...[...reference].sort((a, b) => a[0] - b[0]).map(([v, n]) => [String(v), format.format(n)]),
    ]);
    option(grid, '3').click();
    option(grid, '(Blanks)').click();
    await grid.whenIdle();
    expect(grid.filters.few).to.deep.equal({ kind: 'set', values: [0, 1, 2, 4, 5, 6] });
    expect(grid.rowCount).to.equal(rowCount - blanks - (reference.get(3) as number));
    expect(rows(grid).length).to.be.lessThan(40);

    // 50,000 distinct values: the 1,000 most frequent are listed, and the list says so.
    grid.filters = {};
    await openValues(grid, 'many');
    const counts = new Map<number, number>();
    for (let i = 0; i < rowCount; i++) counts.set(many[i], (counts.get(many[i]) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 1000);
    const listed = top.map(([value]) => value).sort((a, b) => a - b);
    const dialog = popup(grid) as HTMLElement;
    expect(dialog.querySelector('[part="popup-note"]')?.textContent).to.equal(
      `Too many values: the ${format.format(1000)} most frequent of ${format.format(counts.size)} are listed. Only checked values are kept.`,
    );
    expect(options(grid).length).to.be.lessThan(20);
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('1000');
    expect(optionTexts(grid).slice(0, 3)).to.deep.equal(
      listed
        .slice(0, 3)
        .map((value) => [String(value), format.format(counts.get(value) as number)]),
    );
    // A cut list cannot express "all but": it starts empty and keeps exactly what is checked.
    expect(options(grid).every((el) => el.getAttribute('aria-selected') === 'false')).to.equal(
      true,
    );
    options(grid)[0].click();
    options(grid)[2].click();
    await grid.whenIdle();
    expect(grid.filters.many).to.deep.equal({ kind: 'set', values: [listed[0], listed[2]] });
    expect(grid.rowCount).to.equal(
      (counts.get(listed[0]) as number) + (counts.get(listed[2]) as number),
    );
    expect(cell(grid, 0, 2)?.textContent).to.be.oneOf([String(listed[0]), String(listed[2])]);
    options(grid)[0].click();
    options(grid)[2].click();
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({});
    expect(grid.rowCount).to.equal(rowCount);
  });
});

describe('ae-grid filter row', () => {
  it('adds one compact filter per column inside the header cells', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    const headerEl = root(grid).querySelector('[part="header"]') as HTMLElement;
    expect(headerEl.getBoundingClientRect().height).to.equal(72);
    // Still one header row; the filters are inside the column headers.
    expect(root(grid).querySelectorAll('[part="header"] [role="row"]').length).to.equal(1);
    expect(grid.getAttribute('aria-rowcount')).to.equal('601');
    const name = filterInput(grid, 'name');
    expect(name.getAttribute('aria-label')).to.equal('Filter Name');
    expect(name.tabIndex).to.equal(-1);
    expect(name.closest('[role="columnheader"]')).to.equal(header(grid, 'name'));
    expect(
      headerCells(grid).map((el) => !!el.querySelector('[part="filter-input"]')),
    ).to.deep.equal(Array(6).fill(true));
    expect(header(grid, 'name').textContent).to.equal('Name');
    const box = name.getBoundingClientRect();
    expect(box.top).to.be.at.least(headerEl.getBoundingClientRect().top + 36);
    expect(box.bottom).to.be.at.most(headerEl.getBoundingClientRect().bottom);
    await expect(grid).to.be.accessible();

    // Rows start under the taller header and the active row is fully revealed.
    expect((cell(grid, 0, 1) as HTMLElement).getBoundingClientRect().top).to.equal(
      headerEl.getBoundingClientRect().bottom,
    );
    grid.focusCell(40, 'name');
    await grid.whenIdle();
    const active = (grid.getCellElement(40, 'name') as HTMLElement).getBoundingClientRect();
    expect(active.top).to.be.at.least(headerEl.getBoundingClientRect().bottom);
    expect(active.bottom).to.be.at.most(viewport(grid).getBoundingClientRect().bottom);
    grid.focusCell(3, 'name');
    await grid.whenIdle();
    expect(
      (grid.getCellElement(3, 'name') as HTMLElement).getBoundingClientRect().top,
    ).to.be.at.least(headerEl.getBoundingClientRect().bottom);

    // Typing filters after a pause, and a click in the field is not a click on the header.
    const city = filterInput(grid, 'city');
    city.click();
    city.value = 'os';
    city.dispatchEvent(new Event('input', { bubbles: true }));
    expect(grid.filters).to.deep.equal({});
    await wait(350);
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ city: { kind: 'text', op: 'contains', value: 'os' } });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.city === 'Oslo'));
    expect(grid.sort).to.deep.equal([]);
    await enter(grid, city, '');
    expect(grid.filters).to.deep.equal({});

    grid.filterRow = false;
    await grid.whenIdle();
    expect(root(grid).querySelector('[part="filter-input"]')).to.equal(null);
    expect(headerEl.getBoundingClientRect().height).to.equal(36);
    expect((cell(grid, 0, 1) as HTMLElement).getBoundingClientRect().top).to.equal(
      headerEl.getBoundingClientRect().bottom,
    );
  });

  it('is reached with F2, keeps the grid keys out, and returns with Escape', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    grid.focusCell(-1, 'name');
    expect(press(grid, 'F2')).to.equal(false);
    const input = filterInput(grid, 'name');
    expect(root(grid).activeElement).to.equal(input);
    // Keys typed in the field are the field's: nothing is prevented and the active cell stays.
    for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', ' ', 'a', 'ArrowDown']) {
      expect(press(grid, key), key).to.equal(true);
    }
    expect(press(grid, 'a', { ctrlKey: true })).to.equal(true);
    expect(grid.activeCell).to.deep.equal({ rowIndex: -1, rowId: null, columnId: 'name' });
    expect(grid.sort).to.deep.equal([]);
    input.value = 'grace';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(press(grid, 'Enter')).to.equal(false);
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ name: { kind: 'text', op: 'contains', value: 'grace' } });
    expect(root(grid).activeElement).to.equal(input);
    // Escape discards what was typed but not applied, and goes back to the header cell.
    input.value = 'gracexyz';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(press(grid, 'Escape')).to.equal(false);
    expect(root(grid).activeElement).to.equal(header(grid, 'name'));
    await wait(300);
    expect(input.value).to.equal('grace');
    expect(grid.filters.name).to.deep.include({ value: 'grace' });
    // Alt+ArrowDown in the field opens the full panel.
    press(grid, 'F2');
    press(grid, 'ArrowDown', { altKey: true });
    expect(popup(grid)?.getAttribute('aria-label')).to.equal('Filter: Name');
    expect(inputs(grid, 'text')[0].value).to.equal('grace');
    press(grid, 'Escape');
    expect(root(grid).activeElement).to.equal(header(grid, 'name'));
  });

  it('lets typing carry on when the column definitions are assigned again', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id', filterRow: true });
    grid.focusCell(-1, 'city');
    press(grid, 'F2');
    const before = filterInput(grid, 'city');
    before.value = 'li';
    before.dispatchEvent(new Event('input', { bubbles: true }));
    // A wrapper that re-renders assigns equal definitions; every header cell is rebuilt.
    grid.columns = peopleColumns.map((col) => ({ ...col }));
    await grid.whenIdle();
    const after = filterInput(grid, 'city');
    expect(after).to.not.equal(before);
    expect(root(grid).activeElement).to.equal(after);
    expect(after.value).to.equal('li');
    await wait(350);
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ city: { kind: 'text', op: 'contains', value: 'li' } });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.city === 'Lima'));
    // Leaving the field for real is not carried over.
    press(grid, 'Escape');
    grid.columns = peopleColumns.map((col) => ({ ...col }));
    await grid.whenIdle();
    expect(root(grid).activeElement).to.equal(header(grid, 'city'));
    // A very long number text is rejected without work.
    const amount = filterInput(grid, 'amount');
    expect(amount.maxLength).to.equal(64);
    await enter(grid, amount, '1'.repeat(5000));
    expect(amount.getAttribute('aria-invalid')).to.equal('true');
    expect(grid.filters.amount).to.equal(undefined);
  });

  it('reads the number syntax, dates and booleans, and mirrors filters set elsewhere', async () => {
    const grid = await fixture<AeGrid>(
      html`<ae-grid aria-label="Test grid" filter-row style="width:800px;height:400px"></ae-grid>`,
    );
    Object.assign(grid, { columns: peopleColumns, data, rowId: 'id' });
    await grid.whenIdle();
    expect(grid.filterRow).to.equal(true);
    const amount = filterInput(grid, 'amount');
    const cases: Array<[string, AeGridFilter | undefined, (value: number) => boolean]> = [
      ['12', { kind: 'number', op: 'equals', value: 12 }, (v) => v === 12],
      ['>= 20', { kind: 'number', op: 'gte', value: 20 }, (v) => v >= 20],
      ['<-2.5', { kind: 'number', op: 'lt', value: -2.5 }, (v) => v < -2.5],
      ['!= 0', { kind: 'number', op: 'notEquals', value: 0 }, (v) => v !== 0],
      [
        '30..10',
        { kind: 'number', op: 'between', value: 10, valueTo: 30 },
        (v) => v >= 10 && v <= 30,
      ],
    ];
    for (const [text, filter, test] of cases) {
      await enter(grid, amount, text);
      expect(grid.filters.amount, text).to.deep.equal(filter);
      if (filter && filter.kind === 'number' && filter.op !== 'notEquals') {
        expect(grid.getRowIds(), text).to.deep.equal(
          ids((row) => row.amount !== null && test(row.amount)),
        );
      }
      expect(amount.hasAttribute('aria-invalid')).to.equal(false);
    }
    // Text that is not a number filter is marked and changes nothing.
    await enter(grid, amount, 'ten or so');
    expect(amount.getAttribute('aria-invalid')).to.equal('true');
    expect(grid.filters.amount).to.deep.equal(cases[4][1]);
    await enter(grid, amount, '');
    expect(grid.filters).to.deep.equal({});
    expect(amount.hasAttribute('aria-invalid')).to.equal(false);

    const joined = filterInput(grid, 'joined');
    expect(joined.type).to.equal('date');
    await enter(grid, joined, '2024-03-05');
    expect(grid.filters).to.deep.equal({
      joined: { kind: 'date', op: 'equals', value: '2024-03-05' },
    });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.joined === '2024-03-05'));
    await enter(grid, joined, '');

    const active = filterInput(grid, 'active') as unknown as HTMLSelectElement;
    expect(active.tagName).to.equal('SELECT');
    await enter(grid, active, 'true');
    expect(grid.filters).to.deep.equal({ active: { kind: 'set', values: [true] } });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.active === true));
    await enter(grid, active, 'blank');
    expect(grid.filters).to.deep.equal({ active: { kind: 'set', values: [null] } });
    expect(grid.getRowIds()).to.deep.equal(ids((row) => row.active === null));
    await enter(grid, active, '');
    expect(grid.filters).to.deep.equal({});

    // Filters set from code show up; editing keeps their operator.
    grid.filters = {
      name: { kind: 'text', op: 'startsWith', value: 'a' },
      amount: { kind: 'number', op: 'between', value: 1, valueTo: 5 },
      joined: { kind: 'date', op: 'after', value: '2024-06-01' },
      active: { kind: 'set', values: [false] },
      city: { kind: 'set', values: ['Oslo', 'Lima'] },
    };
    await grid.whenIdle();
    expect(filterInput(grid, 'name').value).to.equal('a');
    expect(filterInput(grid, 'amount').value).to.equal('1..5');
    expect(filterInput(grid, 'joined').value).to.equal('2024-06-01');
    expect(filterInput(grid, 'active').value).to.equal('false');
    await enter(grid, filterInput(grid, 'name'), 'b');
    await enter(grid, filterInput(grid, 'joined'), '2024-07-01');
    expect(grid.filters.name).to.deep.equal({ kind: 'text', op: 'startsWith', value: 'b' });
    expect(grid.filters.joined).to.deep.equal({ kind: 'date', op: 'after', value: '2024-07-01' });

    // A filter the field cannot express is summarized by a button that opens the panel.
    expect(filterInput(grid, 'city')).to.equal(null);
    const summary = header(grid, 'city').querySelector('[part="filter-summary"]') as HTMLElement;
    expect(summary.tagName).to.equal('BUTTON');
    expect(summary.textContent).to.equal('2 values selected');
    // The name holds the text the button shows.
    expect(summary.getAttribute('aria-label')).to.equal('Filter City: 2 values selected');
    expect(summary.tabIndex).to.equal(-1);
    await expect(grid).to.be.accessible();
    summary.click();
    await until(() => options(grid).length > 0);
    expect(popup(grid)?.getAttribute('aria-label')).to.equal('Filter: City');
    grid.closePopups();
    grid.filters = {};
    await grid.whenIdle();
    expect(filterInput(grid, 'city').value).to.equal('');
    expect(filterInput(grid, 'name').value).to.equal('');
  });

  it('survives hostile filters and settings', async () => {
    const grid = await mount({
      columns: [...peopleColumns, { id: 'locked', filterable: false }],
      data,
      rowId: 'id',
      filterRow: 'yes' as unknown as boolean,
    });
    // Only `true` turns the row on.
    expect(root(grid).querySelector('[part="filter-cell"]')).to.equal(null);
    grid.filterRow = true;
    await grid.whenIdle();
    expect(header(grid, 'locked').querySelector('[part="filter-input"]')).to.equal(null);
    grid.focusCell(-1, 'locked');
    expect(press(grid, 'F2')).to.equal(true);
    grid.openColumnFilter('locked');
    expect(popup(grid)).to.equal(null);

    const hostile = {
      name: { kind: 'number', op: 'gt', value: 3 },
      amount: { kind: 'text', op: 'contains', value: '<img src=x onerror=alert(1)>' },
      joined: { kind: 'date', op: 'equals', value: 1709596800000 },
      active: { kind: 'set', values: ['maybe', 1, {}, null] },
      city: { kind: 'set', values: Array.from({ length: 20000 }, (_, i) => `v${i}`) },
      nope: { kind: 'text', op: 'contains', value: 'x' },
      __proto__: { kind: 'text', op: 'contains', value: 'x' },
    } as unknown as AeGridFilters;
    grid.filters = hostile;
    await grid.whenIdle();
    const summaries = [...root(grid).querySelectorAll('[part="filter-summary"]')].map(
      (el) => el.textContent,
    );
    expect(summaries).to.deep.equal([
      '> 3',
      'contains "<img src=x onerror=alert(1)>"',
      '3 values selected',
      '10,000 values selected',
    ]);
    expect(root(grid).querySelector('img')).to.equal(null);
    expect(filterInput(grid, 'joined').value).to.equal('2024-03-05');
    // The panel opens on each of them and shows what it can.
    for (const id of ['name', 'amount', 'joined', 'active', 'city']) {
      grid.openColumnFilter(id);
      expect(popup(grid)?.getAttribute('aria-label')).to.contain('Filter: ');
      await grid.whenIdle();
    }
    grid.closePopups();
    grid.filters = {};
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(600);
  });

  it('stays usable with 1,000,000 rows', async function () {
    this.timeout(60000);
    const rowCount = 1_000_000;
    const value = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) value[i] = (Math.imul(i + 1, 2654435761) >>> 0) % 100000;
    const grid = await mount({
      columns: [
        { id: 'n', type: 'number', width: 120 },
        { id: 'value', type: 'number', width: 120 },
      ],
      data: {
        columns: { n: Float64Array.from({ length: rowCount }, (_, i) => i), value },
        rowCount,
      },
      filterRow: true,
    });
    await enter(grid, filterInput(grid, 'value'), '>= 99000');
    let expected = 0;
    let max = -1;
    let maxAt = -1;
    for (let i = 0; i < rowCount; i++) {
      if (value[i] >= 99000) expected++;
      if (value[i] > max) {
        max = value[i];
        maxAt = i;
      }
    }
    expect(grid.rowCount).to.equal(expected);
    expect(rows(grid).length).to.be.lessThan(40);
    expect(indicator(grid, 'value').hidden).to.equal(false);

    grid.focusCell(-1, 'value');
    press(grid, 'ArrowDown', { altKey: true });
    [...root(grid).querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')]
      .find((el) => el.textContent === 'Sort descending')
      ?.click();
    await grid.whenIdle();
    expect(cell(grid, 0, 2)?.textContent).to.equal(String(max));
    expect(cell(grid, 0, 1)?.textContent).to.equal(String(maxAt));
    grid.moveColumn('value', 0);
    grid.setColumnPin('n', 'right');
    await grid.whenIdle();
    expect(cell(grid, 0, 1)?.textContent).to.equal(String(max));
    expect(rows(grid).length).to.be.lessThan(40);
    expect(grid.view).to.deep.include({
      sort: [{ column: 'value', direction: 'desc' }],
      filters: { value: { kind: 'number', op: 'gte', value: 99000 } },
      columnOrder: ['value', 'n'],
      pinned: { left: [], right: ['n'] },
    });
  });
});
