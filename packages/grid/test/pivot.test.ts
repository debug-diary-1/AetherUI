import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridPivot,
  AeGridPivotColumn,
  AeGridPivotEventDetail,
  AeGridViewChangeEventDetail,
} from '../src/index';
import { VIEW_ROWS, cells, focused, mount, press, root, viewport } from './helpers';

type Rec = Record<string, unknown>;
type Fn = 'sum' | 'avg' | 'min' | 'max' | 'count' | 'countDistinct';

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

const columns = [
  { id: 'id', header: 'ID', type: 'number' as const, width: 80 },
  { id: 'region', header: 'Region' },
  { id: 'product', header: 'Product' },
  {
    id: 'year',
    header: 'Year',
    type: 'number' as const,
    format: { kind: 'number' as const, useGrouping: false },
  },
  { id: 'half', header: 'Half' },
  { id: 'amount', header: 'Amount', type: 'number' as const },
  { id: 'qty', header: 'Qty', type: 'number' as const },
  { id: 'rep', header: 'Rep' },
];

/**
 * Deterministic sales rows: an empty region, empty amounts (and one combination with rows but no
 * amounts at all), negative amounts in quarter steps (so every sum is exact in a double), and
 * combinations of region/product/year/half that have no rows.
 */
function sales(count: number): Rec[] {
  const regions = ['North', 'South', 'East', null, 'West'];
  const products = ['Apple', 'Pear', 'Fig'];
  const out: Rec[] = [];
  for (let i = 0; i < count; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    const region = regions[h % 5];
    const product = products[(h >>> 3) % 3];
    const year = 2023 + ((h >>> 5) % 3);
    const half = (h >>> 7) % 2 ? 'H2' : 'H1';
    if (region === 'West' && year === 2025) continue;
    if (region === 'East' && product === 'Fig' && half === 'H1') continue;
    out.push({
      id: i,
      region,
      product,
      year,
      half,
      amount:
        h % 9 === 0 || (region === 'South' && year === 2024) ? null : ((h >>> 9) % 801) / 4 - 100,
      qty: (h >>> 4) % 7,
      rep: h % 7 === 1 ? null : `rep${(h >>> 11) % 6}`,
    });
  }
  return out;
}

/** Reference aggregate: empty cells are skipped; nothing to aggregate is blank, except counts. */
function aggregateOf(values: unknown[], fn: Fn): unknown {
  const present = values.filter((value) => value !== null && value !== undefined);
  if (fn === 'count') return present.length;
  if (fn === 'countDistinct') return new Set(present).size;
  if (present.length === 0) return null;
  const numbers = present as number[];
  const sum = numbers.reduce((a, b) => a + b, 0);
  if (fn === 'sum') return sum;
  if (fn === 'avg') return sum / numbers.length;
  return numbers.reduce((a, b) => (fn === 'min' ? (b < a ? b : a) : b > a ? b : a));
}

const keyOf = (row: Rec, column: string) => row[column] ?? null;

/** Reference value of one cell: the rows under the row path and the column's keys, aggregated. */
function expected(data: Rec[], pivot: AeGridPivot, path: unknown[], col: AeGridPivotColumn) {
  const rowFields = (pivot.rows ?? []).map((item) => item.column);
  const colFields = (pivot.columns ?? []).map((item) => item.column);
  const keys = col.kind === 'value' ? (col.keys as unknown[]) : [];
  const under = data.filter(
    (row) =>
      path.every((key, i) => keyOf(row, rowFields[i]) === key) &&
      keys.every((key, i) => keyOf(row, colFields[i]) === key),
  );
  return {
    value: aggregateOf(
      under.map((row) => row[col.column as string]),
      col.aggregate as Fn,
    ),
    count: under.length,
  };
}

/** Check every value cell of every displayed row against the reference; returns how many. */
function checkAll(grid: AeGrid, data: Rec[], pivot: AeGridPivot): number {
  const generated = grid.getPivotColumns();
  let checked = 0;
  for (let i = 0; i < grid.rowCount; i++) {
    const info = grid.getRow(i);
    if (!info?.pivot) throw new Error(`row ${i} is not a pivot row`);
    const shown = info.data as Rec;
    for (const col of generated) {
      if (col.kind === 'rows') continue;
      const want = expected(data, pivot, info.pivot.path, col);
      if (shown[col.id] !== want.value) {
        throw new Error(
          `row ${JSON.stringify(info.pivot.path)} column ${col.id}: expected ${String(want.value)}, got ${String(shown[col.id])}`,
        );
      }
      checked++;
    }
    const rowsUnder = expected(data, pivot, info.pivot.path, {
      ...generated[0],
      kind: 'total',
      column: 'id',
      aggregate: 'count',
    });
    if (info.pivot.count !== rowsUnder.count) throw new Error(`row ${i}: wrong row count`);
  }
  return checked;
}

const headerRows = (grid: AeGrid) => [
  ...root(grid).querySelectorAll<HTMLElement>('[part="header"] [role="row"]'),
];

/** Rendered row of a pivot for a view index: its ARIA index follows all header rows. */
function prow(grid: AeGrid, index: number): HTMLElement | null {
  return root(grid).querySelector<HTMLElement>(
    `${VIEW_ROWS} [role="row"][aria-rowindex="${index + 1 + headerRows(grid).length}"]`,
  );
}

const dataOf = (grid: AeGrid, index: number) => (grid.getRow(index) as { data: Rec }).data;

const cellText = (grid: AeGrid, index: number, id: string) =>
  grid.getCellElement(index, id)?.textContent ?? null;

/** Labels of the displayed rows (the row-group column). */
const labels = (grid: AeGrid) =>
  Array.from({ length: grid.rowCount }, (_, i) => dataOf(grid, i)['pivot:rows']);

function collect<T>(grid: AeGrid, name: string): T[] {
  const out: T[] = [];
  grid.addEventListener(name, (event) => out.push((event as CustomEvent<T>).detail));
  return out;
}

async function withWarnings(action: (warnings: string[]) => Promise<void>): Promise<void> {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (message: string) => warnings.push(String(message));
  try {
    await action(warnings);
  } finally {
    console.warn = original;
  }
}

/** Text of every file in a (small) ZIP archive, joined. */
async function zipText(blob: Blob): Promise<string> {
  const tail = new DataView(await blob.slice(blob.size - 22).arrayBuffer());
  const count = tail.getUint16(10, true);
  const dirStart = tail.getUint32(16, true);
  const dir = new DataView(await blob.slice(dirStart, blob.size - 22).arrayBuffer());
  let text = '';
  let p = 0;
  for (let i = 0; i < count; i++) {
    const method = dir.getUint16(p + 10, true);
    const packedSize = dir.getUint32(p + 20, true);
    const nameLength = dir.getUint16(p + 28, true);
    const offset = dir.getUint32(p + 42, true);
    const local = new DataView(await blob.slice(offset, offset + 30).arrayBuffer());
    const start = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    const packed = blob.slice(start, start + packedSize).stream();
    const stream =
      method === 0 ? packed : packed.pipeThrough(new DecompressionStream('deflate-raw'));
    text += await new Response(stream).text();
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return text;
}

const data = sales(900);
const full: AeGridPivot = {
  rows: [{ column: 'region' }, { column: 'product' }],
  columns: [{ column: 'year' }, { column: 'half' }],
  values: [
    { column: 'amount', aggregate: 'sum' },
    { column: 'amount', aggregate: 'avg' },
    { column: 'amount', aggregate: 'min' },
    { column: 'amount', aggregate: 'max' },
    { column: 'amount', aggregate: 'count' },
    { column: 'rep', aggregate: 'countDistinct' },
  ],
  rowTotals: true,
  grandTotal: true,
};
const simple: AeGridPivot = {
  rows: [{ column: 'region' }],
  columns: [{ column: 'year' }],
  values: [{ column: 'amount', aggregate: 'sum' }],
  rowTotals: true,
  grandTotal: true,
};
const id = (keys: unknown[], column = 'amount', fn = 'sum') =>
  `pivot:${JSON.stringify(keys)}:${column}:${fn}`;

describe('ae-grid pivot: results', () => {
  it('computes every cell of a two-level pivot exactly, with totals', async () => {
    const grid = await mount({ columns, data, pivot: full });
    expect(grid.pivot).to.deep.equal(full);
    // Collapsed: one row per region (the empty one last) and the total row.
    expect(labels(grid)).to.deep.equal(['East', 'North', 'South', 'West', '(empty)', 'Total']);
    expect(grid.getRow(5)?.pivot).to.deep.include({ total: true, path: [] });
    expect(grid.getRow(5)?.rowId).to.equal('total');
    expect(grid.getRow(0)?.rowId).to.equal('["East"]');
    expect(grid.getRow(4)?.pivot?.path).to.deep.equal([null]);
    expect(grid.indexOfRow('["South"]')).to.equal(2);

    // 3 years x 2 halves x 6 values, the row labels and 6 row totals.
    const generated = grid.getPivotColumns();
    expect(generated.length).to.equal(1 + 36 + 6);
    expect(generated[0]).to.deep.equal({
      id: 'pivot:rows',
      kind: 'rows',
      keys: null,
      column: null,
      aggregate: null,
      header: 'Region / Product',
    });
    expect(generated[1]).to.deep.equal({
      id: 'pivot:[2023,"H1"]:amount:sum',
      kind: 'value',
      keys: [2023, 'H1'],
      column: 'amount',
      aggregate: 'sum',
      header: '2023 / H1 / Amount (sum)',
    });
    expect(generated[42]).to.deep.equal({
      id: 'pivot:total:rep:countDistinct',
      kind: 'total',
      keys: null,
      column: 'rep',
      aggregate: 'countDistinct',
      header: 'Total / Rep (distinct count)',
    });
    expect(checkAll(grid, data, full)).to.equal(6 * 42);

    grid.expandAll();
    await grid.whenIdle();
    // 5 regions with 3 products each, and the total.
    expect(grid.rowCount).to.equal(5 + 15 + 1);
    expect(grid.getRow(1)?.pivot).to.deep.include({ path: ['East', 'Apple'], level: 1 });
    expect(checkAll(grid, data, full)).to.equal(21 * 42);
  });

  it('leaves empty combinations blank, shows 0 for counts, and skips empty cells', async () => {
    const grid = await mount({ columns, data, pivot: full }, { width: 1600, height: 500 });
    grid.expandAll();
    await grid.whenIdle();
    const west = grid.indexOfRow('["West"]');
    const figs = grid.indexOfRow('["East","Fig"]');
    const south = grid.indexOfRow('["South"]');
    // No rows at all: West in 2025, East/Fig in a first half.
    for (const [index, keys] of [
      [west, [2025, 'H1']],
      [figs, [2023, 'H1']],
    ] as Array<[number, unknown[]]>) {
      const shown = grid.getRow(index)?.data as Rec;
      for (const fn of ['sum', 'avg', 'min', 'max']) {
        expect(shown[id(keys, 'amount', fn)], `${fn} of nothing`).to.equal(null);
      }
      expect(shown[id(keys, 'amount', 'count')]).to.equal(0);
      expect(shown[id(keys, 'rep', 'countDistinct')]).to.equal(0);
    }
    // Rows, but no amount in any of them: also blank, and a count of 0.
    const shown = grid.getRow(south)?.data as Rec;
    expect(shown[id([2024, 'H2'])]).to.equal(null);
    expect(shown[id([2024, 'H2'], 'amount', 'count')]).to.equal(0);
    expect(shown[id([2024, 'H2'], 'rep', 'countDistinct')]).to.be.greaterThan(0);
    // What is displayed: nothing for blank, a digit for the count.
    grid.scrollToColumn(id([2023, 'H1'], 'amount', 'count'));
    await grid.whenIdle();
    expect(cellText(grid, figs, id([2023, 'H1']))).to.equal('');
    expect(cellText(grid, figs, id([2023, 'H1'], 'amount', 'count'))).to.equal('0');
    // Negative sums exist and are shown with their sign.
    const negative = grid
      .getPivotColumns()
      .filter((col) => col.aggregate === 'min')
      .some((col) => (dataOf(grid, 0)[col.id] as number) < 0);
    expect(negative).to.equal(true);
  });

  it('pivots without row fields, without column fields and without values', async () => {
    const grid = await mount({ columns, data });
    // Only columns: one total row.
    const across: AeGridPivot = {
      columns: [{ column: 'product' }],
      values: [{ column: 'qty', aggregate: 'sum' }],
    };
    grid.pivot = across;
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(1);
    expect(grid.getPivotColumns().map((col) => col.id)).to.deep.equal([
      'pivot:rows',
      'pivot:["Apple"]:qty:sum',
      'pivot:["Fig"]:qty:sum',
      'pivot:["Pear"]:qty:sum',
    ]);
    checkAll(grid, data, across);

    // Only rows: one value column per value, named by its value alone, and no header rows above.
    const down: AeGridPivot = {
      rows: [{ column: 'product' }],
      values: [
        { column: 'qty', aggregate: 'max' },
        { column: 'amount', aggregate: 'avg' },
      ],
      grandTotal: true,
    };
    grid.pivot = down;
    await grid.whenIdle();
    expect(grid.getPivotColumns().map((col) => col.id)).to.deep.equal([
      'pivot:rows',
      'pivot:[]:qty:max',
      'pivot:[]:amount:avg',
    ]);
    expect(headerRows(grid).length).to.equal(1);
    expect(labels(grid)).to.deep.equal(['Apple', 'Fig', 'Pear', 'Total']);
    checkAll(grid, data, down);

    // No values: the keys alone.
    grid.pivot = { rows: [{ column: 'region' }], columns: [{ column: 'year' }] };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(5);
    expect(grid.getPivotColumns().length).to.equal(1);
  });

  it('sums integers beyond 2^53 exactly and keeps exact big-integer row keys apart', async () => {
    const n = 3000;
    const big = new BigInt64Array(n);
    const key: string[] = [];
    const across: string[] = [];
    for (let i = 0; i < n; i++) {
      big[i] = (i % 3 === 0 ? -1n : 1n) * (9007199254740993n + BigInt(i) * 1000000007n);
      key.push(`k${i % 4}`);
      across.push(i % 2 ? 'odd' : 'even');
    }
    const grid = await mount({
      columns: [{ id: 'key' }, { id: 'across' }, { id: 'big', type: 'number' }],
      data: { columns: { key, across, big }, rowCount: n },
      pivot: {
        rows: [{ column: 'key' }],
        columns: [{ column: 'across' }],
        values: [
          { column: 'big', aggregate: 'sum' },
          { column: 'big', aggregate: 'max' },
        ],
        rowTotals: true,
        grandTotal: true,
      },
    });
    expect(grid.rowCount).to.equal(5);
    for (let g = 0; g < 5; g++) {
      for (const side of ['even', 'odd', 'total']) {
        let sum = 0n;
        let max: bigint | null = null;
        for (let i = 0; i < n; i++) {
          if (g < 4 && i % 4 !== g) continue;
          if (side !== 'total' && across[i] !== side) continue;
          sum += big[i];
          if (max === null || big[i] > max) max = big[i];
        }
        const shown = grid.getRow(g)?.data as Rec;
        const prefix = side === 'total' ? 'pivot:total' : `pivot:["${side}"]`;
        // k0 and k2 only have even rows, k1 and k3 only odd ones.
        expect(shown[`${prefix}:big:sum`], `sum ${g} ${side}`).to.equal(max === null ? null : sum);
        expect(shown[`${prefix}:big:max`], `max ${g} ${side}`).to.equal(max);
      }
    }
    const total = dataOf(grid, 4)['pivot:total:big:sum'] as bigint;
    expect(cellText(grid, 4, 'pivot:total:big:sum')?.replace(/\D/g, '')).to.equal(
      String(total).replace('-', ''),
    );
  });

  it('applies filters and the quick filter before pivoting, and follows new data', async () => {
    const grid = await mount({ columns, data, pivot: simple });
    const filters = collect<{ rowCount: number }>(grid, 'ae-grid-filter');
    grid.filters = { product: { kind: 'text', op: 'equals', value: 'Pear' } };
    await grid.whenIdle();
    const pears = data.filter((row) => row.product === 'Pear');
    expect(grid.filteredRowCount).to.equal(pears.length);
    expect(filters[filters.length - 1].rowCount).to.equal(pears.length);
    expect(grid.totalRowCount).to.equal(data.length);
    checkAll(grid, pears, simple);

    grid.quickFilter = 'north';
    await grid.whenIdle();
    const north = pears.filter((row) => row.region === 'North');
    expect(labels(grid)).to.deep.equal(['North', 'Total']);
    checkAll(grid, north, simple);

    // A filter that leaves nothing: no rows, and no crash.
    grid.quickFilter = 'no such thing';
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(0);
    expect(grid.getPivotColumns().map((col) => col.id)).to.deep.equal([
      'pivot:rows',
      'pivot:total:amount:sum',
    ]);

    grid.quickFilter = '';
    grid.filters = {};
    const next = sales(300);
    grid.data = next;
    await grid.whenIdle();
    expect(checkAll(grid, next, simple)).to.be.greaterThan(10);
  });
});

describe('ae-grid pivot: rows, header and accessibility', () => {
  it('expands and collapses row groups like tree rows, from the keyboard too', async () => {
    const grid = await mount({ columns, data, pivot: full });
    expect(grid.getAttribute('role')).to.equal('treegrid');
    const first = prow(grid, 0) as HTMLElement;
    expect(first.getAttribute('aria-expanded')).to.equal('false');
    expect(first.getAttribute('aria-level')).to.equal('1');
    expect(first.getAttribute('aria-setsize')).to.equal('6');
    expect(grid.setRowExpanded(0, true)).to.equal(true);
    await grid.whenIdle();
    expect(labels(grid).slice(0, 5)).to.deep.equal(['East', 'Apple', 'Fig', 'Pear', 'North']);
    expect(prow(grid, 0)?.getAttribute('aria-expanded')).to.equal('true');
    expect(prow(grid, 1)?.getAttribute('aria-level')).to.equal('2');
    expect(prow(grid, 1)?.hasAttribute('aria-expanded')).to.equal(false);
    expect(prow(grid, 1)?.getAttribute('aria-setsize')).to.equal('3');

    // Keyboard: ArrowRight on the row-group cell opens, ArrowLeft closes; focus stays on it.
    grid.focusCell(4, 'pivot:rows');
    expect(focused(grid)).to.deep.equal([4 + 4, 1]);
    press(grid, 'ArrowRight');
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(6 + 3 + 3);
    expect(grid.activeCell?.rowId).to.equal('["North"]');
    expect(focused(grid)).to.deep.equal([4 + 4, 1]);
    press(grid, 'ArrowLeft');
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(6 + 3);
    expect(focused(grid)).to.deep.equal([4 + 4, 1]);

    // The open groups are remembered by key: they survive a sort, a filter and new values.
    grid.sort = [{ column: 'pivot:rows', direction: 'desc' }];
    await grid.whenIdle();
    // Empty keys stay last in both directions (`nulls: 'last'` is the default of a sort entry).
    expect(labels(grid)).to.deep.equal([
      'West',
      'South',
      'North',
      'East',
      'Pear',
      'Fig',
      'Apple',
      '(empty)',
      'Total',
    ]);
    expect(grid.activeCell?.rowId).to.equal('["North"]');
    grid.setGroupExpanded(['West'], true);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(12);
    grid.collapseAll();
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(6);
  });

  it('shows the pivot keys in header rows with spans and ARIA row and column indices', async () => {
    const pivot: AeGridPivot = {
      rows: [{ column: 'region' }],
      columns: [{ column: 'year' }, { column: 'half' }],
      values: [
        { column: 'amount', aggregate: 'sum' },
        { column: 'qty', aggregate: 'max' },
      ],
      rowTotals: true,
    };
    const grid = await mount({ columns, data, pivot }, { width: 2400, height: 400 });
    const rowsOfHeader = headerRows(grid);
    expect(rowsOfHeader.length).to.equal(3);
    expect(rowsOfHeader.map((el) => el.getAttribute('aria-rowindex'))).to.deep.equal([
      '1',
      '2',
      '3',
    ]);
    // 1 + 3 * 2 * 2 + 2 columns.
    expect(grid.getAttribute('aria-colcount')).to.equal('15');
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(grid.rowCount + 3));
    const describeRow = (el: Element) =>
      cells(el).map((cell) => [
        cell.textContent,
        Number(cell.getAttribute('aria-colindex')),
        Number(cell.getAttribute('aria-colspan') ?? 1),
      ]);
    expect(describeRow(rowsOfHeader[0])).to.deep.equal([
      ['Year', 1, 1],
      ['2023', 2, 4],
      ['2024', 6, 4],
      ['2025', 10, 4],
      ['Total', 14, 2],
    ]);
    expect(describeRow(rowsOfHeader[1])).to.deep.equal([
      ['Half', 1, 1],
      ['H1', 2, 2],
      ['H2', 4, 2],
      ['H1', 6, 2],
      ['H2', 8, 2],
      ['H1', 10, 2],
      ['H2', 12, 2],
    ]);
    // The total columns have one header cell over both rows.
    expect(cells(rowsOfHeader[0])[4].getAttribute('aria-rowspan')).to.equal('2');
    for (const el of rowsOfHeader.slice(0, 2)) {
      for (const cell of cells(el)) expect(cell.getAttribute('role')).to.equal('columnheader');
    }
    // The column headers show the value; their accessible name is the whole path.
    const leaf = cells(rowsOfHeader[2]);
    expect(leaf.length).to.equal(15);
    expect(leaf[0].textContent).to.equal('Region');
    expect(leaf[3].querySelector('[part="header-label"]')?.textContent).to.equal('Amount (sum)');
    expect(leaf[3].getAttribute('aria-label')).to.equal('2023 / H2 / Amount (sum)');
    expect(leaf[14].getAttribute('aria-label')).to.equal('Total / Qty (maximum)');
    // A header cell covers exactly its columns, and the body starts below all header rows.
    const span = cells(rowsOfHeader[0])[1].getBoundingClientRect();
    const from = leaf[1].getBoundingClientRect();
    const to = leaf[4].getBoundingClientRect();
    expect(Math.abs(span.left - from.left)).to.be.below(1);
    expect(Math.abs(span.right - to.right)).to.be.below(1);
    expect(
      Math.abs(span.bottom - cells(rowsOfHeader[1])[1].getBoundingClientRect().top),
    ).to.be.below(2);
    const body = (prow(grid, 0) as HTMLElement).getBoundingClientRect();
    expect(Math.abs(body.top - from.bottom)).to.be.below(2);
    expect(prow(grid, 0)?.getAttribute('aria-rowindex')).to.equal('4');

    // Leaving pivot mode removes the header rows and restores the row indices.
    grid.pivot = null;
    await grid.whenIdle();
    expect(headerRows(grid).length).to.equal(1);
    expect(grid.getAttribute('aria-rowcount')).to.equal(String(data.length + 1));
    expect(
      root(grid).querySelector('[part="body"] [role="row"]')?.getAttribute('aria-rowindex'),
    ).to.equal('2');
    expect(grid.getAttribute('role')).to.equal('grid');
  });

  it('moves through cells and headers with the keyboard and keeps focus through changes', async () => {
    const grid = await mount({ columns, data, pivot: simple });
    grid.focusCell(1, 'pivot:[2024]:amount:sum');
    expect(focused(grid)).to.deep.equal([4, 3]);
    press(grid, 'ArrowRight');
    press(grid, 'ArrowDown');
    expect(grid.activeCell).to.deep.include({
      rowIndex: 2,
      columnId: 'pivot:[2025]:amount:sum',
      rowId: '["South"]',
    });
    press(grid, 'End', { ctrlKey: true });
    expect(grid.activeCell).to.deep.include({ rowId: 'total', columnId: 'pivot:total:amount:sum' });
    press(grid, 'Home', { ctrlKey: true });
    expect(focused(grid)).to.deep.equal([3, 1]);
    // Up from the first row: the column header (the leaf header row, the second ARIA row).
    press(grid, 'ArrowUp');
    expect(focused(grid)).to.deep.equal([2, 1]);
    press(grid, 'ArrowRight');
    // Enter on a header sorts by that generated column; focus stays on the header.
    press(grid, 'Enter');
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'pivot:[2023]:amount:sum', direction: 'asc' }]);
    expect(focused(grid)).to.deep.equal([2, 2]);
    expect(root(grid).activeElement?.getAttribute('aria-sort')).to.equal('ascending');
    press(grid, 'ArrowDown');
    expect(focused(grid)).to.deep.equal([3, 2]);
    // New data: the active row is found again by its key.
    grid.focusCell(grid.indexOfRow('["West"]'), 'pivot:[2024]:amount:sum');
    grid.data = sales(500);
    await grid.whenIdle();
    expect(grid.activeCell?.rowId).to.equal('["West"]');
    expect(root(grid).activeElement?.getAttribute('data-column-id')).to.equal(
      'pivot:[2024]:amount:sum',
    );
    // Leaving pivot mode with focus inside: focus stays in the grid.
    grid.pivot = null;
    await grid.whenIdle();
    expect(root(grid).activeElement !== null).to.equal(true);
    expect(grid.contains(document.activeElement) || document.activeElement === grid).to.equal(true);
  });

  it('is accessible collapsed, expanded, sorted and with pinned and hidden columns', async () => {
    const grid = await mount({ columns, data, pivot: full });
    await expect(grid).to.be.accessible();
    grid.expandAll();
    grid.sort = [{ column: 'pivot:total:amount:sum', direction: 'desc' }];
    await grid.whenIdle();
    await expect(grid).to.be.accessible();
    grid.setColumnPin('pivot:total:amount:sum', 'right');
    grid.setColumnVisible('pivot:[2023,"H1"]:amount:avg', false);
    grid.focusCell(2, 'pivot:[2023,"H1"]:amount:sum');
    await grid.whenIdle();
    await expect(grid).to.be.accessible();
  });

  it('turns editing and row selection off and reports itself', async () => {
    const grid = await mount({
      columns: columns.map((col) => ({ ...col, editable: true })),
      data,
      selectionMode: 'multiple',
      checkboxSelection: true,
      selectedRowIds: [3, 4],
      rowId: 'id',
    });
    const events = collect<AeGridPivotEventDetail>(grid, 'ae-grid-pivot');
    const views = collect<AeGridViewChangeEventDetail>(grid, 'ae-grid-view-change');
    const edits = collect(grid, 'ae-grid-cell-edit-request');
    grid.pivot = simple;
    await grid.whenIdle();
    expect(events).to.deep.equal([
      {
        pivot: simple,
        rowCount: 6,
        columnCount: 4,
        totalColumnCount: 3,
        truncated: false,
        source: 'api',
      },
    ]);
    expect(views.some((detail) => detail.reason === 'pivot')).to.equal(true);
    expect(live()).to.contain('Pivot');
    // No checkbox column, nothing selected on screen, nothing editable.
    expect(grid.getPivotColumns().length).to.equal(5);
    expect(root(grid).querySelectorAll('[aria-selected="true"]').length).to.equal(0);
    grid.focusCell(1, 'pivot:[2024]:amount:sum');
    expect(grid.startEditing(1, 'pivot:[2024]:amount:sum')).to.equal(false);
    press(grid, 'F2');
    press(grid, ' ');
    press(grid, 'a', { ctrlKey: true });
    expect(root(grid).querySelector('[part="editor"]') === null).to.equal(true);
    expect(edits.length).to.equal(0);
    expect(grid.applyEdits([{ rowId: 3, columnId: 'amount', value: 1 }]).applied).to.equal(0);
    // The selection of data rows is kept for when the grid shows them again.
    expect(grid.selectedRowIds).to.deep.equal([3, 4]);
    grid.pivot = null;
    await grid.whenIdle();
    expect(events.length).to.equal(2);
    expect(events[1]).to.deep.include({ pivot: null, columnCount: 0 });
    expect(grid.selectedRowIds).to.deep.equal([3, 4]);
    expect(root(grid).querySelectorAll('[aria-selected="true"]').length).to.be.greaterThan(0);
  });
});

describe('ae-grid pivot: sorting, columns and view state', () => {
  it('sorts row groups by a generated column, by the row totals and by key', async () => {
    const column = id([2024]);
    const grid = await mount({
      columns,
      data,
      pivot: { ...simple, rows: [{ column: 'region' }, { column: 'product' }] },
      // Known before the pivot is: the first result is already in this order.
      sort: [{ column, direction: 'desc' }],
    });
    grid.expandAll();
    await grid.whenIdle();
    const valuesOf = (level: number, columnId: string) => {
      const out: unknown[] = [];
      for (let i = 0; i < grid.rowCount; i++) {
        const info = grid.getRow(i);
        if (info?.pivot?.level === level && !info.pivot.total)
          out.push((info.data as Rec)[columnId]);
      }
      return out;
    };
    const descending = (list: unknown[]) =>
      list.every((value, i) => {
        if (i === 0) return true;
        const before = list[i - 1];
        // Blanks last, whatever the direction.
        return value === null || (before !== null && (before as number) >= (value as number));
      });
    const top = valuesOf(0, column);
    expect(top.length).to.equal(5);
    expect(top.includes(null)).to.equal(true);
    expect(descending(top)).to.equal(true);
    expect(top[top.length - 1]).to.equal(null);
    // The products are ordered inside each region, and the total row stays last.
    for (let i = 0; i < grid.rowCount; i++) {
      const info = grid.getRow(i);
      if (info?.pivot?.level !== 0 || info.pivot.total) continue;
      const inside = [1, 2, 3].map((n) => dataOf(grid, i + n)[column]);
      expect(descending(inside), `children of row ${i}`).to.equal(true);
    }
    expect(grid.getRow(grid.rowCount - 1)?.pivot?.total).to.equal(true);
    checkAll(grid, data, grid.pivot as AeGridPivot);

    // By the row totals, ascending, from the header.
    const header = () =>
      root(grid).querySelector<HTMLElement>(
        '[data-column-id="pivot:total:amount:sum"][role="columnheader"]',
      ) as HTMLElement;
    header().click();
    await grid.whenIdle();
    expect(grid.sort).to.deep.equal([{ column: 'pivot:total:amount:sum', direction: 'asc' }]);
    expect(header().getAttribute('aria-sort')).to.equal('ascending');
    const totals = valuesOf(0, 'pivot:total:amount:sum') as number[];
    expect(totals.every((value, i) => i === 0 || totals[i - 1] <= value)).to.equal(true);

    // Two keys: by label descending inside equal counts is not needed; label alone, descending.
    grid.sort = [{ column: 'pivot:rows', direction: 'desc' }];
    await grid.whenIdle();
    expect(valuesOf(0, 'pivot:rows')).to.deep.equal(['West', 'South', 'North', 'East', '(empty)']);
    grid.sort = [{ column: 'pivot:rows', direction: 'desc', nulls: 'first' }];
    await grid.whenIdle();
    expect(valuesOf(0, 'pivot:rows')).to.deep.equal(['(empty)', 'West', 'South', 'North', 'East']);
    expect(valuesOf(1, 'pivot:rows').slice(0, 3)).to.deep.equal(['Pear', 'Fig', 'Apple']);
    // A column of the data is not a column of the pivot: the entry waits for the table, without
    // a warning, and the pivot is not sorted by it.
    await withWarnings(async (warnings) => {
      grid.sort = [{ column: 'amount', direction: 'asc' }];
      await grid.whenIdle();
      expect(grid.sort).to.deep.equal([{ column: 'amount', direction: 'asc' }]);
      expect(warnings).to.deep.equal([]);
      expect(valuesOf(0, 'pivot:rows')).to.deep.equal([
        'East',
        'North',
        'South',
        'West',
        '(empty)',
      ]);
    });
  });

  it('resizes, moves, pins and hides generated columns; header spans follow', async () => {
    const pivot: AeGridPivot = {
      rows: [{ column: 'region' }],
      columns: [{ column: 'year' }],
      values: [
        { column: 'amount', aggregate: 'sum' },
        { column: 'qty', aggregate: 'sum' },
      ],
    };
    const grid = await mount({ columns, data, pivot }, { width: 1400, height: 400 });
    const top = () =>
      cells(headerRows(grid)[0]).map((cell) => [
        cell.textContent,
        Number(cell.getAttribute('aria-colspan') ?? 1),
      ]);
    expect(top()).to.deep.equal([
      ['Year', 1],
      ['2023', 2],
      ['2024', 2],
      ['2025', 2],
    ]);
    grid.setColumnWidth(id([2023]), 200);
    grid.setColumnVisible(id([2024], 'qty'), false);
    // Moved between the two 2025 columns: the 2025 header is split around it.
    grid.moveColumn(id([2023], 'qty'), 5);
    await grid.whenIdle();
    expect(grid.view.columnWidths?.[id([2023])]).to.equal(200);
    expect(grid.view.hidden).to.deep.equal([id([2024], 'qty')]);
    expect(top()).to.deep.equal([
      ['Year', 1],
      ['2023', 1],
      ['2024', 1],
      ['2025', 1],
      ['2023', 1],
      ['2025', 1],
    ]);
    const leaf = cells(headerRows(grid)[1]);
    expect(leaf.map((cell) => cell.getAttribute('data-column-id'))).to.deep.equal([
      'pivot:rows',
      id([2023]),
      id([2024]),
      id([2025]),
      id([2023], 'qty'),
      id([2025], 'qty'),
    ]);
    expect(Math.round(leaf[1].getBoundingClientRect().width)).to.equal(200);
    // Pinned to the end: its own header cell, at the right edge, with the right column index.
    grid.setColumnPin(id([2025]), 'right');
    await grid.whenIdle();
    const pinned = cells(headerRows(grid)[0]).pop() as HTMLElement;
    expect(pinned.textContent).to.equal('2025');
    expect(pinned.getAttribute('aria-colindex')).to.equal('6');
    const edge = viewport(grid).getBoundingClientRect().right;
    expect(Math.abs(pinned.getBoundingClientRect().right - edge)).to.be.below(20);
    checkAll(grid, data, pivot);
    // The values are still under their headers.
    const shown = grid.getRow(0)?.data as Rec;
    expect(cellText(grid, 0, id([2025]))?.replace(/[^\d.-]/g, '')).to.equal(
      String(shown[id([2025])]).replace(/[^\d.-]/g, ''),
    );
    // The column menu of a generated column has no grouping or filter items.
    grid.openColumnMenu(id([2023]));
    const items = [...root(grid).querySelectorAll('[role="menu"] [role^="menuitem"]')].map(
      (item) => item.textContent,
    );
    expect(items.some((text) => /sort ascending/i.test(text ?? ''))).to.equal(true);
    expect(items.some((text) => /group|filter/i.test(text ?? ''))).to.equal(false);
    grid.closePopups();
  });

  it('round-trips through the view, and leaving pivot mode restores the columns', async () => {
    const before = await mount({
      columns,
      data,
      sort: [{ column: 'amount', direction: 'desc' }],
    });
    before.setColumnWidth('region', 222);
    before.setColumnPin('id', 'left');
    before.setColumnVisible('rep', false);
    await before.whenIdle();
    const plain = JSON.stringify(before.view);
    expect(before.view.pivot).to.equal(undefined);

    before.pivot = { ...full, values: full.values?.slice(0, 2) };
    await before.whenIdle();
    before.setRowExpanded(1, true);
    before.sort = [{ column: 'pivot:total:amount:sum', direction: 'desc' }];
    before.setColumnWidth(id([2024, 'H1']), 180);
    before.setColumnPin('pivot:total:amount:sum', 'right');
    before.setColumnVisible(id([2023, 'H2'], 'amount', 'avg'), false);
    before.moveColumn(id([2025, 'H2']), 1);
    await before.whenIdle();
    const view = JSON.parse(JSON.stringify(before.view));
    expect(view.pivot).to.deep.equal(before.pivot);
    expect(view.sort).to.deep.equal([{ column: 'pivot:total:amount:sum', direction: 'desc' }]);
    expect(view.columnWidths[id([2024, 'H1'])]).to.equal(180);
    expect(view.pinned.right).to.deep.equal(['pivot:total:amount:sum']);

    // A fresh grid given only the view shows the same thing.
    const after = await mount({ columns, data, view });
    expect(JSON.parse(JSON.stringify(after.view))).to.deep.equal(view);
    expect(labels(after)).to.deep.equal(labels(before));
    expect(after.rowCount).to.equal(before.rowCount);
    for (let i = 0; i < after.rowCount; i++) {
      expect(after.getRow(i)?.data).to.deep.equal(before.getRow(i)?.data);
    }
    expect(
      cells(headerRows(after)[2]).map((cell) => cell.getAttribute('data-column-id')),
    ).to.deep.equal(
      cells(headerRows(before)[2]).map((cell) => cell.getAttribute('data-column-id')),
    );

    // Leaving: the grid's own columns come back exactly as they were, with their sort.
    before.sort = [];
    before.pivot = null;
    await before.whenIdle();
    const restored = JSON.parse(JSON.stringify(before.view));
    expect({ ...restored, sort: JSON.parse(plain).sort }).to.deep.equal(JSON.parse(plain));
    expect(before.rowCount).to.equal(data.length);
    // `view.pivot = null` in a view also leaves pivot mode.
    after.view = { pivot: null } as never;
    await after.whenIdle();
    expect(after.pivot).to.equal(null);
    expect(after.rowCount).to.equal(data.length);
    expect(after.view.pivot).to.equal(undefined);
  });

  it('caps the number of generated columns, with a warning, an announcement and an event', async () => {
    await withWarnings(async (warnings) => {
      const grid = await mount({ columns, data });
      const events = collect<AeGridPivotEventDetail>(grid, 'ae-grid-pivot');
      // One column per id: 900-odd combinations, two values each.
      const pivot: AeGridPivot = {
        rows: [{ column: 'region' }],
        columns: [{ column: 'id' }],
        values: [
          { column: 'qty', aggregate: 'sum' },
          { column: 'qty', aggregate: 'count' },
        ],
        rowTotals: true,
        maxColumns: 40,
      };
      grid.pivot = pivot;
      await grid.whenIdle();
      expect(events.length).to.equal(1);
      expect(events[0]).to.deep.include({
        columnCount: 40 + 2,
        totalColumnCount: data.length * 2,
        truncated: true,
      });
      expect(grid.getPivotColumns().length).to.equal(1 + 40 + 2);
      expect(warnings.filter((text) => text.includes('maxColumns')).length).to.equal(1);
      expect(warnings.join('\n')).to.contain(`first 40 of ${data.length * 2} value columns`);
      expect(live()).to.contain(
        `first 40 of ${(data.length * 2).toLocaleString('en-US')} value columns`,
      );
      // The columns that are shown are right, and the row totals still cover every row.
      checkAll(grid, data, pivot);

      // The default cap is 1,000 value columns; the DOM holds only the columns in view.
      grid.pivot = { ...pivot, maxColumns: undefined };
      await grid.whenIdle();
      expect(grid.getPivotColumns().length).to.equal(1 + 1000 + 2);
      expect(events[1].truncated).to.equal(true);
      expect(root(grid).querySelectorAll('[role="columnheader"]').length).to.be.below(80);
      expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.below(400);
      grid.scrollToColumn(grid.getPivotColumns()[900].id);
      await grid.whenIdle();
      const shown = grid.getPivotColumns()[900];
      expect(cellText(grid, 0, shown.id)).to.not.equal(null);
      expect(
        cells(headerRows(grid)[0]).some((cell) => cell.textContent === shown.keys?.[0]?.toString()),
      ).to.equal(true);
      checkAll(grid, data, grid.pivot as AeGridPivot);
    });
  });

  it('ignores or clamps hostile pivot values without crashing', async () => {
    await withWarnings(async (warnings) => {
      const grid = await mount({ columns, data });
      const deep: Rec = {};
      let node = deep;
      for (let i = 0; i < 2000; i++) node = node.rows = {} as Rec;
      const hostile: unknown[] = [
        5,
        'region',
        [],
        true,
        deep,
        { rows: 'region', columns: 7, values: {} },
        { rows: [{ column: 'nope' }, null, 3, { column: {} }, [['region']]] },
        { rows: [{ column: 'region' }], columns: [{ column: 'region' }] },
        {
          values: [
            { column: 'amount', aggregate: 'explode' },
            { column: 'region', aggregate: 'sum' },
          ],
        },
        { rows: [{ column: 'region' }], maxColumns: -5 },
        { rows: [{ column: 'region' }], maxColumns: 1e12 },
        { rows: [{ column: 'region' }], maxColumns: Number.NaN },
        { rows: [{ column: 'region' }], maxColumns: '10', rowTotals: 'yes', grandTotal: 1 },
        { rows: Array.from({ length: 50_000 }, () => ({ column: 'region' })) },
        { rows: columns.map((col) => ({ column: col.id })), columns: [{ column: '__proto__' }] },
        JSON.parse('{"__proto__": {"rows": [{"column": "region"}]}, "constructor": 1}'),
        { values: Array.from({ length: 500 }, () => ({ column: 'qty', aggregate: 'sum' })) },
      ];
      for (const value of hostile) {
        grid.pivot = value as AeGridPivot;
        await grid.whenIdle();
        const pivot = grid.pivot;
        if (pivot) {
          expect((pivot.rows ?? []).length).to.be.at.most(8);
          expect((pivot.values ?? []).length).to.be.at.most(20);
          expect(pivot.maxColumns ?? 1000).to.be.within(1, 1900);
          checkAll(grid, data, pivot);
        } else {
          expect(grid.rowCount).to.equal(data.length);
        }
        expect(grid.getPivotColumns().length).to.be.at.most(2000);
      }
      // Values that are not a pivot at all leave the grid as it is.
      for (const value of [5, 'region', [], true]) {
        grid.pivot = value as never;
        expect(grid.pivot).to.equal(null);
      }
      // Hostile ids in the state of a pivoted view.
      grid.view = {
        pivot: simple,
        sort: [
          { column: 'pivot:[', direction: 'asc' },
          { column: `pivot:${'['.repeat(50_000)}`, direction: 'asc' },
          { column: 'pivot:[{"a":1}]:amount:sum', direction: 'asc' },
          { column: 'pivot:total:nope:sum', direction: 'desc' },
          { column: 'pivot:[1e999]:amount:sum', direction: 'desc' },
        ],
        columnOrder: ['nope', 'pivot:rows', 5, null] as never,
        columnWidths: { 'pivot:rows': -40, nope: 1e9, [id([2024])]: 1e9 },
        pinned: { left: 'x', right: [id([2024]), 'nope'] } as never,
        hidden: ['nope', id([2023])],
      };
      await grid.whenIdle();
      expect(grid.pivot).to.deep.equal(simple);
      expect(grid.rowCount).to.equal(6);
      // A sort on a column of this pivot that has no rows is kept; the malformed ones are not.
      expect(grid.sort.length).to.be.at.most(1);
      expect(grid.view.hidden).to.deep.equal([id([2023])]);
      expect(grid.view.pinned?.right).to.deep.equal([id([2024])]);
      expect(grid.view.columnWidths?.[id([2024])]).to.be.at.most(2000);
      checkAll(grid, data, simple);
      expect(warnings.length).to.be.greaterThan(8).and.lessThan(80);
    });
  });

  it('shows keys and labels as text, never as markup', async () => {
    const evil = '<img src=x onerror="window.__pwned = 1">';
    const grid = await mount({
      columns: [
        { id: 'a', header: evil },
        { id: 'b', header: '<b>B</b>' },
        { id: 'n', type: 'number' },
      ],
      data: [
        { a: evil, b: '<i>x</i>', n: 1 },
        { a: '=HYPERLINK("x")', b: evil, n: 2 },
      ],
      pivot: {
        rows: [{ column: 'a' }],
        columns: [{ column: 'b' }],
        values: [{ column: 'n', aggregate: 'sum' }],
        grandTotal: true,
      },
    });
    expect(root(grid).querySelector('img, i, b') === null).to.equal(true);
    expect((window as unknown as Rec).__pwned).to.equal(undefined);
    expect(cells(headerRows(grid)[0]).map((cell) => cell.textContent)).to.deep.equal([
      '<b>B</b>',
      '<i>x</i>',
      evil,
    ]);
    expect(labels(grid)).to.include(evil);
  });
});

describe('ae-grid pivot: with grouping, tree data and the pointer', () => {
  it('leaves groups, the total row, aggregates and their expansion as they were', async () => {
    const grid = await mount({
      columns,
      data,
      group: [{ column: 'region' }],
      grandTotal: true,
      aggregates: { amount: 'sum', qty: 'max' },
    });
    grid.setGroupExpanded(['North'], true);
    await grid.whenIdle();
    const before = JSON.stringify(grid.view);
    const rowCount = grid.rowCount;
    const kinds = () => Array.from({ length: 12 }, (_, i) => grid.getRowKind(i)).join();
    const kindsBefore = kinds();
    const totals = () => root(grid).querySelectorAll('[part~="total-row"]').length;
    expect(totals()).to.equal(1);

    grid.pivot = simple;
    await grid.whenIdle();
    // One total row (the pivot's), no group rows, the pivot's own columns.
    expect(labels(grid)).to.deep.equal(['East', 'North', 'South', 'West', '(empty)', 'Total']);
    expect(totals()).to.equal(1);
    expect(root(grid).querySelectorAll('[part~="group-row"]').length).to.equal(0);
    checkAll(grid, data, simple);
    // The grouping is still what the grid will return to.
    expect(grid.group).to.deep.equal([{ column: 'region' }]);
    expect(grid.aggregates).to.deep.equal({ amount: 'sum', qty: 'max' });
    grid.setRowExpanded(0, true);
    await grid.whenIdle();

    grid.pivot = null;
    await grid.whenIdle();
    expect(JSON.stringify(grid.view)).to.equal(before);
    expect(grid.rowCount).to.equal(rowCount);
    expect(kinds()).to.equal(kindsBefore);
    expect(totals()).to.equal(1);
    expect(grid.getRowKind(grid.rowCount - 1)).to.equal('total');

    // Tree data: the pivot takes precedence and the tree comes back.
    const tree = await mount({
      columns,
      data: data.slice(0, 40).map((item, i) => ({ ...item, parent: i < 4 ? null : i % 4 })),
      tree: { parentField: 'parent' },
    });
    expect(tree.rowCount).to.equal(4);
    tree.setRowExpanded(1, true);
    await tree.whenIdle();
    const open = tree.rowCount;
    tree.pivot = simple;
    await tree.whenIdle();
    expect(tree.getRow(0)?.pivot?.level).to.equal(0);
    expect(tree.getPivotColumns().length).to.be.greaterThan(2);
    tree.pivot = null;
    await tree.whenIdle();
    expect(tree.rowCount).to.equal(open);
    expect(tree.getRow(0)?.tree?.level).to.equal(0);
    expect(tree.getRow(0)?.pivot).to.equal(undefined);
  });

  it('takes a press on the pinned total row for the total row, not the row behind it', async () => {
    const grid = await mount({ columns, data, pivot: full });
    grid.expandAll();
    await grid.whenIdle();
    const last = grid.rowCount - 1;
    // The total row is at the bottom edge, over a row of the middle of the list.
    const cellEl = grid.getCellElement(last, 'pivot:[2023,"H1"]:amount:sum') as HTMLElement;
    const box = cellEl.getBoundingClientRect();
    expect(box.bottom).to.be.at.most(viewport(grid).getBoundingClientRect().bottom + 1);
    expect(grid.getRow(last)?.pivot?.total).to.equal(true);
    const options = {
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
      button: 0,
      buttons: 1,
      pointerType: 'mouse',
    };
    const hit = root(grid).elementFromPoint(options.clientX, options.clientY) as HTMLElement;
    expect(hit === cellEl || cellEl.contains(hit)).to.equal(true);
    cellEl.dispatchEvent(new PointerEvent('pointerdown', options));
    cellEl.dispatchEvent(new MouseEvent('mousedown', options));
    cellEl.dispatchEvent(new PointerEvent('pointerup', { ...options, buttons: 0 }));
    cellEl.dispatchEvent(new MouseEvent('click', options));
    await grid.whenIdle();
    expect(grid.activeCell).to.deep.include({
      rowIndex: last,
      rowId: 'total',
      columnId: 'pivot:[2023,"H1"]:amount:sum',
    });
    // The view did not jump to the row's place at the end of the list.
    expect(viewport(grid).scrollTop).to.equal(0);
  });
});

describe('ae-grid pivot: ranges, copy and export', () => {
  it('copies and exports what is shown, with flattened headers', async () => {
    const grid = await mount({ columns, data, pivot: simple }, { width: 1200, height: 400 });
    grid.setRowExpanded(0, false);
    const generated = grid.getPivotColumns();
    const names = generated.map((col) => col.header);
    expect(names).to.deep.equal([
      'Region',
      '2023 / Amount (sum)',
      '2024 / Amount (sum)',
      '2025 / Amount (sum)',
      'Total / Amount (sum)',
    ]);
    const raw = (value: unknown) => (value === null || value === undefined ? '' : String(value));
    const lines = (formatted: boolean) =>
      Array.from({ length: grid.rowCount }, (_, i) =>
        generated.map((col) =>
          formatted ? cellText(grid, i, col.id) : raw(dataOf(grid, i)[col.id]),
        ),
      );
    // CSV: raw values, one line per displayed row, the total row included.
    const csv = await (await grid.exportCsv()).text();
    expect(csv).to.equal([names, ...lines(false)].map((line) => `${line.join(',')}\r\n`).join(''));
    // The reference agrees with the data, blanks included (South has no amounts in 2024).
    const south = csv.split('\r\n')[3].split(',');
    expect(south[0]).to.equal('South');
    expect(south[2]).to.equal('');
    checkAll(grid, data, simple);
    const formatted = await (await grid.exportCsv({ values: 'formatted', delimiter: '\t' })).text();
    expect(formatted).to.equal(
      [names, ...lines(true)].map((line) => `${line.join('\t')}\r\n`).join(''),
    );
    // Chosen columns, by generated id.
    const two = await (
      await grid.exportCsv({ columns: ['pivot:total:amount:sum', 'pivot:rows'], headers: false })
    ).text();
    expect(two.split('\r\n')[0]).to.equal(`${lines(false)[0][4]},East`);

    // XLSX: the same headers and labels, numbers as numbers.
    const sheet = await zipText(await grid.exportXlsx());
    for (const name of names) expect(sheet).to.contain(name);
    for (const label of ['East', 'North', 'South', 'West', '(empty)', 'Total']) {
      expect(sheet).to.contain(label);
    }
    expect(sheet).to.contain(`<v>${String(dataOf(grid, 0)[id([2023])])}</v>`);

    // A range over value cells and the total row: copied as displayed.
    grid.ranges = [
      { startRow: 3, endRow: 5, startColumn: id([2024]), endColumn: 'pivot:total:amount:sum' },
    ];
    await grid.whenIdle();
    const copy = await grid.copy({ headers: true });
    expect(copy.rowCount).to.equal(3);
    expect(copy.columnCount).to.equal(3);
    expect(copy.text.split(/\r?\n/)).to.deep.equal(
      [
        names.slice(2),
        ...lines(true)
          .slice(3)
          .map((line) => line.slice(2)),
      ].map((line) => line.join('\t')),
    );
    expect(grid.getCellElement(5, id([2024]))?.getAttribute('aria-selected')).to.equal('true');
    const range = await (await grid.exportCsv({ scope: 'range', headers: false })).text();
    expect(range).to.equal(
      lines(false)
        .slice(3)
        .map((line) => `${line.slice(2).join(',')}\r\n`)
        .join(''),
    );
    // Pasting into a pivot changes nothing.
    grid.focusCell(1, id([2024]));
    const result = grid.paste('1\t2\n3\t4');
    expect(result).to.equal(null);
    checkAll(grid, data, simple);
  });
});

describe('ae-grid pivot at one million rows', () => {
  const n = 1_000_000;
  const low = new Uint8Array(n);
  const across = new Uint8Array(n);
  const mid = new Uint16Array(n);
  const value = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    low[i] = h % 7;
    across[i] = (h >>> 3) % 12;
    mid[i] = (h >>> 7) % 500;
    // Quarter steps, positive and negative: every partial sum is exact in a double.
    value[i] = ((h >>> 8) % 4001) / 4 - 500;
  }
  const bigColumns = [
    { id: 'low', type: 'number' as const },
    { id: 'across', type: 'number' as const },
    { id: 'mid', type: 'number' as const },
    { id: 'value', type: 'number' as const },
  ];
  const bigData = { columns: { low, across, mid, value }, rowCount: n };

  it('pivots a low-cardinality column in the Worker and stays bounded', async function () {
    this.timeout(120_000);
    const original = Worker.prototype.postMessage;
    let runs = 0;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      if ((args[0] as { t?: string })?.t === 'run') runs++;
      return (original as (...rest: unknown[]) => void).apply(this, args);
    } as typeof original;
    let grid: AeGrid;
    try {
      grid = await mount({
        columns: bigColumns,
        data: bigData,
        pivot: {
          rows: [{ column: 'low' }, { column: 'mid' }],
          columns: [{ column: 'across' }],
          values: [
            { column: 'value', aggregate: 'sum' },
            { column: 'value', aggregate: 'max' },
            { column: 'value', aggregate: 'count' },
          ],
          rowTotals: true,
          grandTotal: true,
        },
      });
      expect(runs, 'computed in the Worker').to.be.greaterThan(0);
    } finally {
      Worker.prototype.postMessage = original;
    }
    expect(grid.rowCount).to.equal(8);
    expect(grid.getPivotColumns().length).to.equal(1 + 12 * 3 + 3);
    // Reference: one pass over the data.
    const sum = new Float64Array(8 * 13);
    const max = new Float64Array(8 * 13).fill(-Infinity);
    const count = new Float64Array(8 * 13);
    const add = (cell: number, v: number) => {
      sum[cell] += v;
      count[cell]++;
      if (v > max[cell]) max[cell] = v;
    };
    for (let i = 0; i < n; i++) {
      for (const r of [low[i], 7]) {
        add(r * 13 + across[i], value[i]);
        add(r * 13 + 12, value[i]);
      }
    }
    for (let r = 0; r < 8; r++) {
      const shown = grid.getRow(r)?.data as Rec;
      for (let c = 0; c <= 12; c++) {
        const prefix = c === 12 ? 'pivot:total' : `pivot:[${c}]`;
        expect(shown[`${prefix}:value:sum`], `sum ${r}/${c}`).to.equal(sum[r * 13 + c]);
        expect(shown[`${prefix}:value:max`], `max ${r}/${c}`).to.equal(max[r * 13 + c]);
        expect(shown[`${prefix}:value:count`], `count ${r}/${c}`).to.equal(count[r * 13 + c]);
      }
    }
    // Opening a group shows its 500 children without computing the pivot again.
    runs = 0;
    grid.setRowExpanded(2, true);
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(8 + 500);
    const child = grid.getRow(3 + 77);
    expect(child?.pivot?.path).to.deep.equal([2, 77]);
    let want = 0;
    for (let i = 0; i < n; i++)
      if (low[i] === 2 && mid[i] === 77 && across[i] === 5) want += value[i];
    expect((child as { data: Rec }).data['pivot:[5]:value:sum']).to.equal(want);
    // The DOM stays small, and scrolling paints rows of the pivot, not of the data.
    grid.scrollToRow(400);
    await grid.whenIdle();
    expect(root(grid).querySelectorAll('[part="body"] [role="row"]').length).to.be.below(60);
    expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.below(1200);
    expect(prow(grid, 400)?.getAttribute('data-row-id')).to.equal(grid.getRow(400)?.rowId);
    // The total row stays in view at the bottom edge.
    const total = prow(grid, grid.rowCount - 1) as HTMLElement;
    const edge = viewport(grid).getBoundingClientRect().bottom;
    expect(total.textContent).to.contain('Total');
    expect(Math.abs(total.getBoundingClientRect().bottom - edge)).to.be.below(24);

    // A high-cardinality pivot column is capped, not built.
    await withWarnings(async (warnings) => {
      grid.pivot = {
        rows: [{ column: 'low' }],
        columns: [{ column: 'value' }],
        values: [{ column: 'value', aggregate: 'count' }],
      };
      await grid.whenIdle();
      expect(grid.getPivotColumns().length).to.equal(1001);
      expect(warnings.some((text) => text.includes('first 1000 of 4001 value columns'))).to.equal(
        true,
      );
    });
    // Leaving pivot mode shows the million rows again.
    grid.pivot = null;
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(n);
  });
});
