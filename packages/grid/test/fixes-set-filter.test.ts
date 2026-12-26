import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, root } from './helpers';

const popup = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="popup"]');
const options = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')];
/** Rendered options as [label, count, checked]. */
const listed = (grid: AeGrid) =>
  options(grid).map((el) => [
    el.children[1].textContent,
    el.children[2].textContent,
    el.getAttribute('aria-selected') === 'true',
  ]);
const option = (grid: AeGrid, label: string) =>
  options(grid).find((el) => el.children[1].textContent === label) as HTMLElement;
const setSize = (grid: AeGrid) => Number(options(grid)[0]?.getAttribute('aria-setsize') ?? 0);
const note = (grid: AeGrid) =>
  (popup(grid) as HTMLElement).querySelector('[part="popup-note"]') as HTMLElement;
const searchBox = (grid: AeGrid) =>
  (popup(grid) as HTMLElement).querySelector('input[type="search"]') as HTMLInputElement;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const fmt = new Intl.NumberFormat();

async function until(condition: () => boolean, timeout = 15000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting for a condition');
    await wait(10);
  }
}

async function openValues(grid: AeGrid, columnId: string): Promise<void> {
  grid.openColumnFilter(columnId);
  const mode = (popup(grid) as HTMLElement).querySelector('select');
  if (mode && mode.value !== 'values') {
    mode.value = 'values';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
  }
  await until(() => options(grid).length > 0);
}

/** Type in the panel's search box and wait until the list has settled on the answer. */
async function search(grid: AeGrid, text: string, settled: () => boolean): Promise<void> {
  const box = searchBox(grid);
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await until(settled);
}

interface Item {
  id: number;
  sku: string;
  region: string;
  qty: number;
}

/** `distinct` SKUs; SKU k is on the rows i with i % distinct === k, so low SKUs are most frequent. */
function items(count: number, distinct: number): Item[] {
  const regions = ['north', 'south', 'east', 'west'];
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    sku: `sku-${String(i % distinct).padStart(5, '0')}`,
    region: regions[i % 4],
    qty: i % distinct,
  }));
}

const columns = [
  { id: 'id', type: 'number' as const },
  { id: 'sku' },
  { id: 'region' },
  { id: 'qty', type: 'number' as const },
];

describe('ae-grid fixes: set filter value list', () => {
  for (const [rowCount, where] of [
    [9000, 'on the main thread'],
    [120_000, 'in the Worker'],
  ] as const) {
    it(`searches all distinct values, not only the listed ones (${where})`, async function () {
      this.timeout(60_000);
      const distinct = 6000;
      const data = items(rowCount, distinct);
      const grid = await mount({ columns, data, rowId: 'id' });
      await openValues(grid, 'sku');
      expect(setSize(grid)).to.equal(1000);
      expect(note(grid).textContent).to.contain(`of ${fmt.format(distinct)}`);
      const rare = 'sku-05999';
      const rareRows = data.filter((row) => row.sku === rare).length;
      // The least frequent value is not among the 1,000 listed ones.
      expect(rareRows).to.be.greaterThan(0);

      // One exact value from the unlisted part.
      await search(grid, '05999', () => setSize(grid) === 1);
      expect(listed(grid)).to.deep.equal([[rare, fmt.format(rareRows), false]]);
      expect(note(grid).hidden).to.equal(true);
      option(grid, rare).click();
      await grid.whenIdle();
      expect(grid.filters).to.deep.equal({ sku: { kind: 'set', values: [rare] } });
      expect(grid.rowCount).to.equal(rareRows);
      expect(listed(grid)).to.deep.equal([[rare, fmt.format(rareRows), true]]);

      // Case does not matter, and a search that matches many is capped with a note.
      await search(grid, 'SKU-059', () => setSize(grid) === 100);
      expect(listed(grid)[0][0]).to.equal('sku-05900');
      await search(grid, 'sku-0', () => setSize(grid) === 1000);
      expect(note(grid).hidden).to.equal(false);
      expect(note(grid).textContent).to.contain(fmt.format(5000));
      expect(note(grid).textContent).to.contain('more');

      // "Select all search results" selects what is listed.
      await search(grid, '-0599', () => setSize(grid) === 10);
      const all = (popup(grid) as HTMLElement).querySelector(
        '.filter-values input[type="checkbox"]',
      ) as HTMLInputElement;
      expect(all.indeterminate).to.equal(true);
      all.click();
      await grid.whenIdle();
      const chosen = Array.from({ length: 10 }, (_, i) => `sku-0599${i}`);
      expect(
        [...(grid.filters.sku as { values: string[] }).values].sort(),
        'ten values',
      ).to.deep.equal(chosen);
      expect(grid.rowCount).to.equal(data.filter((row) => chosen.includes(row.sku)).length);

      // Nothing matches: an empty list, and the grid is left alone.
      await search(grid, 'no such sku', () => options(grid).length === 0);
      expect(grid.rowCount).to.equal(data.filter((row) => chosen.includes(row.sku)).length);

      // Back to the full list: the selected values are in it, checked, with the frequent ones.
      await search(grid, '', () => setSize(grid) === 1010);
      expect(note(grid).textContent).to.contain('most frequent');
      const list = root(grid).querySelector('[role="listbox"]') as HTMLElement;
      list.scrollTop = list.scrollHeight;
      await until(() => options(grid).some((el) => el.children[1].textContent === rare));
      expect(listed(grid).filter((entry) => entry[2]).length).to.be.greaterThan(0);
      expect(option(grid, rare).getAttribute('aria-selected')).to.equal('true');
      // Unchecking one of them narrows the filter by exactly that value.
      option(grid, rare).click();
      await grid.whenIdle();
      expect([...(grid.filters.sku as { values: string[] }).values].sort()).to.deep.equal(
        chosen.slice(0, 9),
      );
      await expect(grid).to.be.accessible();
    });
  }

  it('lists a selected value that is not among the most frequent when the panel opens', async () => {
    const data = items(9000, 6000);
    const grid = await mount({
      columns,
      data,
      rowId: 'id',
      filters: { sku: { kind: 'set', values: ['sku-05999', 'sku-00001', 'not in the data'] } },
    });
    await openValues(grid, 'sku');
    expect(setSize(grid)).to.equal(1001);
    expect(listed(grid).slice(0, 3)).to.deep.equal([
      ['sku-00000', '2', false],
      ['sku-00001', '2', true],
      ['sku-00002', '2', false],
    ]);
    const list = root(grid).querySelector('[role="listbox"]') as HTMLElement;
    list.scrollTop = list.scrollHeight;
    await until(() => options(grid).some((el) => el.children[1].textContent === 'sku-05999'));
    expect(option(grid, 'sku-05999').getAttribute('aria-selected')).to.equal('true');
    expect(option(grid, 'sku-05999').children[2].textContent).to.equal('1');
  });

  it('searches number columns by their digits', async function () {
    this.timeout(60_000);
    const rowCount = 200_000;
    const many = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++) many[i] = i % 40_000;
    const grid = await mount({
      columns: [{ id: 'many', type: 'number' }],
      data: { columns: { many }, rowCount },
    });
    await openValues(grid, 'many');
    expect(setSize(grid)).to.equal(1000);
    await search(grid, '39999', () => setSize(grid) === 1);
    expect(listed(grid)).to.deep.equal([['39999', '5', false]]);
    option(grid, '39999').click();
    await grid.whenIdle();
    expect(grid.filters).to.deep.equal({ many: { kind: 'set', values: [39999] } });
    expect(grid.rowCount).to.equal(5);
  });

  for (const [rowCount, where] of [
    [2400, 'on the main thread'],
    [120_000, 'in the Worker'],
  ] as const) {
    it(`shows values and counts of the rows that pass the other filters (${where})`, async function () {
      this.timeout(60_000);
      const data = items(rowCount, 12);
      const grid = await mount({ columns, data, rowId: 'id' });
      const reference = (rowsIn: Item[]) => {
        const counts = new Map<string, number>();
        for (const row of rowsIn) counts.set(row.sku, (counts.get(row.sku) ?? 0) + 1);
        return [...counts].sort().map(([sku, n]) => [sku, fmt.format(n)]);
      };
      const labels = () => listed(grid).map((entry) => entry.slice(0, 2));

      // No other filter: every value, counted over all rows.
      await openValues(grid, 'sku');
      expect(labels()).to.deep.equal(reference(data).slice(0, options(grid).length));
      expect(setSize(grid)).to.equal(12);

      // Another column's filter narrows values and counts...
      grid.filters = { region: { kind: 'set', values: ['north'] } };
      await grid.whenIdle();
      await openValues(grid, 'sku');
      const north = data.filter((row) => row.region === 'north');
      expect(setSize(grid)).to.equal(reference(north).length);
      expect(setSize(grid)).to.equal(3);
      expect(labels()).to.deep.equal(reference(north));
      expect(listed(grid).every((entry) => entry[2])).to.equal(true);

      // ...and so do a condition on a number column and the quick filter.
      grid.filters = {
        region: { kind: 'set', values: ['north', 'south'] },
        qty: { kind: 'number', op: 'lt', value: 6 },
      };
      grid.quickFilter = 'sku-0000';
      await grid.whenIdle();
      await openValues(grid, 'sku');
      const passing = data.filter(
        (row) => (row.region === 'north' || row.region === 'south') && row.qty < 6,
      );
      expect(labels()).to.deep.equal(reference(passing));
      grid.quickFilter = '';

      // The column's own filter does not narrow its own list; its values stay checked, and a
      // selected value that no row passing the other filters has is still listed, with 0.
      grid.filters = {
        region: { kind: 'set', values: ['north'] },
        sku: { kind: 'set', values: ['sku-00004', 'sku-00001', 'sku-00099'] },
      };
      await grid.whenIdle();
      await openValues(grid, 'sku');
      expect(listed(grid)).to.deep.equal([
        ['sku-00000', fmt.format(north.filter((row) => row.sku === 'sku-00000').length), false],
        ['sku-00001', '0', true],
        ['sku-00004', fmt.format(north.filter((row) => row.sku === 'sku-00004').length), true],
        ['sku-00008', fmt.format(north.filter((row) => row.sku === 'sku-00008').length), false],
      ]);
      // Checking a value keeps the hidden selection.
      option(grid, 'sku-00008').click();
      await grid.whenIdle();
      expect(grid.filters.sku).to.deep.equal({
        kind: 'set',
        values: ['sku-00001', 'sku-00004', 'sku-00008'],
      });
      expect(grid.rowCount).to.equal(
        north.filter((row) => row.sku === 'sku-00004' || row.sku === 'sku-00008').length,
      );
    });
  }
});
