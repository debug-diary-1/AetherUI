import { expect, fixture, html } from '@open-wc/testing';
import { defineAeGrid } from '../src/index';
import type { AeGrid, AeGridColumn } from '../src/index';
import { unzipText } from './files';
import { mount } from './helpers';

defineAeGrid();

type Row = Record<string, unknown>;

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Collect console warnings while `run` runs. */
async function warnings(run: () => Promise<unknown>): Promise<string[]> {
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

/**
 * How long the page was kept busy while something ran: the longest task the browser reports
 * (50 ms and more) and the longest wait for a frame.
 */
function watch() {
  const tasks: number[] = [];
  const observer = new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) tasks.push(entry.duration);
  });
  observer.observe({ entryTypes: ['longtask'] });
  let gap = 0;
  let last = performance.now();
  let on = true;
  const tick = () => {
    const now = performance.now();
    gap = Math.max(gap, now - last);
    last = now;
    if (on) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return {
    async stop() {
      // What the observer has not delivered yet.
      await new Promise((resolve) => setTimeout(resolve, 60));
      on = false;
      observer.disconnect();
      return { task: Math.round(Math.max(0, ...tasks)), frame: Math.round(gap) };
    },
  };
}

/**
 * Bounds for a busy machine. The shapes below took between 3 and 180 seconds before the cost
 * of a block of rows was bounded, and take a few hundredths of a second now.
 */
const FIRST_ROWS_MS = 1000;
const BLOCK_MS = 400;

/** `count` rules that never match, every other one on the field `kind`. */
function rules(count: number, match?: string) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push({
      when: { kind: 'text' as const, op: 'equals' as const, value: `never ${i}` },
      field: i % 2 ? 'kind' : undefined,
      span: 2 + (i % 3),
    });
  }
  if (match !== undefined) {
    out[count - 1] = {
      when: { kind: 'text' as const, op: 'equals' as const, value: match },
      field: 'kind',
      span: 2,
    };
  }
  return out;
}

/**
 * Give a grid its columns and rows and wait for the first rows: the time until a body cell is in
 * the document and a frame came after it, and how long the page was blocked meanwhile.
 */
async function firstRows(columns: AeGridColumn[], data: Row[]) {
  const grid = await fixture<AeGrid>(
    html`<ae-grid aria-label="Test grid" style="width:900px;height:420px"></ae-grid>`,
  );
  await grid.whenIdle();
  const watching = watch();
  const start = performance.now();
  grid.rowId = 'id';
  grid.columns = columns;
  grid.data = data;
  let time = -1;
  while (time < 0 && performance.now() - start < 30000) {
    await frame();
    if (grid.shadowRoot?.querySelector('[part="body"] [part~="cell"]')) {
      time = performance.now() - start;
    }
  }
  await grid.whenIdle();
  const busy = await watching.stop();
  return { grid, time: Math.round(time), busy };
}

describe('<ae-grid> cell spanning: the cost of merging columns with colSpan rules', () => {
  it('199 merging columns with 20 rules each over 5,000 rows show their first rows at once', async () => {
    const columns: AeGridColumn[] = [];
    for (let c = 0; c < 199; c++) {
      columns.push({
        id: `c${c}`,
        width: 90,
        rowSpan: { blanks: true },
        colSpan: { rules: rules(20) },
      });
    }
    const data: Row[] = [];
    for (let i = 0; i < 5000; i++) data.push({ id: i });
    const { grid, time, busy } = await firstRows(columns, data);
    expect(time).to.be.greaterThan(-1);
    expect(time).to.be.lessThan(FIRST_ROWS_MS);
    expect(busy.task).to.be.lessThan(BLOCK_MS);
    // 199 key reads and 3,980 rule tests per row: a block of 32 rows fits the budget of 262,144.
    expect(grid.getCellSpan(0, 'c0')).to.deep.equal({
      rowIndex: 0,
      columnId: 'c0',
      rowSpan: 32,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(2500, 'c3')).to.deep.equal({
      rowIndex: 2496,
      columnId: 'c3',
      rowSpan: 32,
      columnSpan: 1,
    });
    expect(grid.getCellElement(0, 'c0')?.getAttribute('aria-rowspan')).to.equal('32');
    // Scrolling to other blocks and selecting everything stay quick as well.
    const later = watch();
    const scroller = grid.scrollElement as HTMLElement;
    for (let i = 1; i <= 12; i++) {
      scroller.scrollTop = (i / 12) * (scroller.scrollHeight - scroller.clientHeight);
      await frame();
    }
    grid.cellSelection = 'range';
    const before = performance.now();
    grid.ranges = [{ startRow: 0, endRow: 4999, startColumn: 'c0', endColumn: 'c198' }];
    expect(grid.ranges.length).to.equal(1);
    await grid.whenIdle();
    await frame();
    expect(performance.now() - before).to.be.lessThan(FIRST_ROWS_MS);
    expect((await later.stop()).task).to.be.lessThan(BLOCK_MS);
  });

  it('pinned rule columns, rules that sometimes match and long runs of equal values over 40,000 rows', async () => {
    const columns: AeGridColumn[] = [];
    for (let c = 0; c < 60; c++) {
      columns.push({
        id: `c${c}`,
        field: c < 30 ? 'same' : `c${c}`,
        width: 90,
        pin: c < 3 ? 'left' : undefined,
        rowSpan: true,
        colSpan: { rules: rules(20, 'wide') },
      });
    }
    const data: Row[] = [];
    for (let i = 0; i < 40000; i++) {
      const row: Row = { id: i, same: 'all', kind: i % 20000 === 9999 ? 'wide' : 'row' };
      for (let c = 30; c < 60; c++) row[`c${c}`] = `v${Math.floor(i / 5000)}`;
      data.push(row);
    }
    const { grid, time, busy } = await firstRows(columns, data);
    expect(time).to.be.greaterThan(-1);
    expect(time).to.be.lessThan(FIRST_ROWS_MS);
    expect(busy.task).to.be.lessThan(BLOCK_MS);
    // 60 reads and 1,200 tests per row: blocks of 128 rows.
    expect(grid.getCellSpan(100, 'c0')?.rowSpan).to.equal(128);
    // Row 9,999 is wide in every other column, so the merged cells of its block (9,984 to
    // 10,111) end before it and start again after it.
    expect(grid.getCellSpan(9990, 'c4')).to.deep.equal({
      rowIndex: 9984,
      columnId: 'c4',
      rowSpan: 15,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(10050, 'c4')).to.deep.equal({
      rowIndex: 10000,
      columnId: 'c4',
      rowSpan: 112,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(9999, 'c4')).to.deep.equal({
      rowIndex: 9999,
      columnId: 'c3',
      rowSpan: 1,
      columnSpan: 2,
    });
    // A pinned cell does not reach into the unpinned columns: the third one stays narrow.
    expect(grid.getCellSpan(9999, 'c1')).to.deep.equal({
      rowIndex: 9999,
      columnId: 'c0',
      rowSpan: 1,
      columnSpan: 2,
    });
    expect(grid.getCellSpan(9999, 'c2')?.columnSpan).to.equal(1);
    const later = watch();
    const scroller = grid.scrollElement as HTMLElement;
    for (let i = 1; i <= 12; i++) {
      scroller.scrollTop = (i / 12) * (scroller.scrollHeight - scroller.clientHeight);
      await frame();
    }
    expect((await later.stop()).task).to.be.lessThan(BLOCK_MS);
  });

  it('60 columns that merge by another field within two more, with 20 rules and a span field, over 30,000 rows', async () => {
    const columns: AeGridColumn[] = [];
    for (let c = 0; c < 60; c++) {
      columns.push({
        id: `c${c}`,
        width: 90,
        rowSpan: { by: `g${c % 3}`, within: ['g0', 'g1'], blanks: c % 2 === 0 },
        colSpan: { field: 'w', rules: rules(20) },
      });
    }
    const data: Row[] = [];
    for (let i = 0; i < 30000; i++) {
      data.push({ id: i, g0: 'A', g1: `B${Math.floor(i / 20000)}`, g2: 'C', kind: 'row' });
    }
    const { grid, time, busy } = await firstRows(columns, data);
    expect(time).to.be.greaterThan(-1);
    expect(time).to.be.lessThan(FIRST_ROWS_MS);
    expect(busy.task).to.be.lessThan(BLOCK_MS);
    // 180 reads and 1,260 tests per row: blocks of 128 rows.
    expect(grid.getCellSpan(300, 'c5')).to.deep.equal({
      rowIndex: 256,
      columnId: 'c5',
      rowSpan: 128,
      columnSpan: 1,
    });
    // The outer field changes at row 20,000, inside the block that starts at 19,968.
    expect(grid.getCellSpan(19990, 'c7')).to.deep.equal({
      rowIndex: 19968,
      columnId: 'c7',
      rowSpan: 32,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(20000, 'c7')).to.deep.equal({
      rowIndex: 20000,
      columnId: 'c7',
      rowSpan: 96,
      columnSpan: 1,
    });
    const later = watch();
    grid.cellSelection = 'range';
    grid.ranges = [{ startRow: 0, endRow: 29999, startColumn: 'c0', endColumn: 'c59' }];
    expect(grid.ranges.length).to.equal(1);
    await grid.whenIdle();
    await frame();
    expect((await later.stop()).task).to.be.lessThan(BLOCK_MS);
  });

  it('says once how tall a merged cell can be when the columns make a row costly', async () => {
    const columns: AeGridColumn[] = [];
    for (let c = 0; c < 40; c++) {
      columns.push({ id: `c${c}`, width: 90, rowSpan: { blanks: true } });
    }
    const data: Row[] = [];
    for (let i = 0; i < 9000; i++) data.push({ id: i });
    let grid!: AeGrid;
    const seen = await warnings(async () => {
      grid = await mount({ columns, data, rowId: 'id' });
      await frame();
      await frame();
    });
    // 40 reads per row: 262,144 / 40 is 6,553, and the block is the power of two below it.
    expect(seen.filter((text) => text.includes('rowSpan'))).to.deep.equal([
      '[ae-grid] rowSpan: with 40 merging columns and 0 colSpan rules a merged cell covers at most 4096 rows',
    ]);
    expect(grid.getCellSpan(5000, 'c9')).to.deep.equal({
      rowIndex: 4096,
      columnId: 'c9',
      rowSpan: 4096,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(8500, 'c9')?.rowSpan).to.equal(808);
  });
});

describe('<ae-grid> cell spanning: within the budget nothing changes', () => {
  interface Line {
    id: number;
    region: string;
    country: string;
    city: string | null;
    kind: string;
    wide: number;
    qty: number;
  }

  function lines(count: number, seed: number): Line[] {
    let state = seed;
    const random = () => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    const out: Line[] = [];
    let region = 0;
    let country = 0;
    let city = 0;
    for (let i = 0; i < count; i++) {
      if (random() < 0.08) region++;
      if (random() < 0.2) country++;
      if (random() < 0.4) city++;
      out.push({
        id: i,
        region: `R${region}`,
        country: `C${country}`,
        city: random() < 0.1 ? null : `T${city}`,
        kind: random() < 0.15 ? 'section' : random() < 0.1 ? 'note' : 'row',
        wide: random() < 0.1 ? 2 : 1,
        qty: i,
      });
    }
    return out;
  }

  const columns: AeGridColumn[] = [
    { id: 'region', width: 100, pin: 'left', rowSpan: true },
    { id: 'country', width: 100, rowSpan: { within: ['region'] } },
    {
      id: 'city',
      width: 100,
      rowSpan: { blanks: true },
      colSpan: {
        rules: [
          { when: { kind: 'text', op: 'equals', value: 'section' }, field: 'kind', span: 3 },
          { when: { kind: 'text', op: 'equals', value: 'note' }, field: 'kind', span: 2 },
        ],
      },
    },
    { id: 'kind', width: 90, rowSpan: true },
    { id: 'qty', type: 'number', width: 90, colSpan: { field: 'wide' } },
    { id: 'id', type: 'number', width: 90, rowSpan: { by: 'region' } },
  ];
  const ids = columns.map((column) => column.id as string);

  /** Every cell of the rows, from the data alone: [first row, last row, first column, last column] per position. */
  function reference(data: Line[]): number[][][] {
    const wide = data.map((line) => {
      const cover = ids.map((_, c) => [c, c]);
      // `city` (2) covers up to three columns by rule; `qty` (4) two by its field, unless covered.
      const want = line.kind === 'section' ? 3 : line.kind === 'note' ? 2 : 1;
      let covered = -1;
      if (want > 1) {
        for (let c = 2; c < 2 + want; c++) cover[c] = [2, 2 + want - 1];
        covered = 2 + want - 1;
      }
      if (covered < 4 && line.wide > 1) {
        cover[4] = [4, 5];
        cover[5] = [4, 5];
      }
      return cover;
    });
    const key: Array<(line: Line) => string | null> = [
      (line) => line.region,
      (line) => `${line.region}|${line.country}`,
      (line) => String(line.city),
      (line) => line.kind,
      () => null,
      (line) => line.region,
    ];
    return data.map((line, r) =>
      ids.map((_, c) => {
        const [left, right] = wide[r][c];
        if (left !== right) return [r, r, left, right];
        const own = key[c](line);
        if (own === null) return [r, r, c, c];
        const joins = (other: number) =>
          wide[other][c][0] === wide[other][c][1] && key[c](data[other]) === own;
        let top = r;
        while (top > 0 && joins(top - 1)) top--;
        let bottom = r;
        while (bottom < data.length - 1 && joins(bottom + 1)) bottom++;
        return [top, bottom, c, c];
      }),
    );
  }

  it('every position resolves to the cell a reference computes from the data', async () => {
    const data = lines(400, 7);
    const grid = await mount({ columns, data, rowId: 'id' });
    const cells = reference(data);
    const wrong: string[] = [];
    // Asked in an order that jumps between rows, as scrolling and exports do.
    for (let step = 0; step < data.length; step++) {
      const r = (step * 149) % data.length;
      for (let c = 0; c < ids.length; c++) {
        const [top, bottom, left, right] = cells[r][c];
        const span = grid.getCellSpan(r, ids[c]);
        const got = span
          ? `${span.rowIndex},${span.columnId},${span.rowSpan},${span.columnSpan}`
          : 'null';
        const want = `${top},${ids[left]},${bottom - top + 1},${right - left + 1}`;
        if (got !== want && wrong.length < 5) wrong.push(`${r}/${ids[c]}: ${got}, not ${want}`);
      }
    }
    expect(wrong).to.deep.equal([]);
  });

  it('the rendered cells carry the extents of the reference', async () => {
    const data = lines(400, 11);
    const grid = await mount({ columns, data, rowId: 'id' });
    const cells = reference(data);
    const scroller = grid.scrollElement as HTMLElement;
    const wrong: string[] = [];
    for (const top of [0, 2200, 5100, 9000]) {
      scroller.scrollTop = top;
      await frame();
      await grid.whenIdle();
      const first = Math.floor(scroller.scrollTop / 32) + 1;
      for (let r = first; r < first + 6; r++) {
        for (let c = 0; c < ids.length; c++) {
          const [rowTop, rowBottom, left, right] = cells[r][c];
          const el = grid.getCellElement(r, ids[c]);
          const want = `${ids[left]}|${rowBottom > rowTop ? rowBottom - rowTop + 1 : ''}|${right > left ? right - left + 1 : ''}`;
          const got = el
            ? `${el.getAttribute('data-column-id')}|${el.getAttribute('aria-rowspan') ?? ''}|${el.getAttribute('aria-colspan') ?? ''}`
            : 'none';
          if (got !== want && wrong.length < 5) wrong.push(`${r}/${ids[c]}: ${got}, not ${want}`);
        }
      }
    }
    expect(wrong).to.deep.equal([]);
  });

  it('a run of 10,000 equal rows is still cut at 8,192, on screen and in the files', async () => {
    const data: Row[] = [];
    for (let i = 0; i < 10000; i++) {
      data.push({ id: i, region: 'North', kind: i === 9000 ? 'section' : 'row', qty: i });
    }
    let grid!: AeGrid;
    const seen = await warnings(async () => {
      grid = await mount({
        columns: [
          { id: 'region', width: 120, rowSpan: true },
          {
            id: 'kind',
            width: 120,
            rowSpan: true,
            colSpan: {
              rules: [{ when: { kind: 'text', op: 'equals', value: 'section' }, span: 2 }],
            },
          },
          { id: 'qty', type: 'number', width: 90 },
        ],
        data,
        rowId: 'id',
      });
      await frame();
    });
    // No cut is reported (that the column asks for both kinds of span is another matter).
    expect(
      seen.filter((text) => text.includes('Span') && !text.includes('rowSpan and colSpan')),
    ).to.deep.equal([]);
    expect(grid.getCellSpan(5, 'region')?.rowSpan).to.equal(8192);
    expect(grid.getCellSpan(8192, 'region')?.rowSpan).to.equal(1808);
    expect(grid.getCellSpan(8500, 'kind')).to.deep.equal({
      rowIndex: 8192,
      columnId: 'kind',
      rowSpan: 808,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(9000, 'qty')).to.deep.equal({
      rowIndex: 9000,
      columnId: 'kind',
      rowSpan: 1,
      columnSpan: 2,
    });
    expect(grid.getCellElement(0, 'region')?.getAttribute('aria-rowspan')).to.equal('8192');
    const sheet = (await unzipText(await grid.exportXlsx())).get(
      'xl/worksheets/sheet1.xml',
    ) as string;
    const merges = [...sheet.matchAll(/<mergeCell ref="([A-Z0-9:]+)"\/>/g)].map(
      (match) => match[1],
    );
    expect(merges).to.deep.equal([
      'A2:A8193',
      'B2:B8193',
      'A8194:A10001',
      'B8194:B9001',
      'B9002:C9002',
      'B9003:B10001',
    ]);
    // A range around the wide cell grows to the whole merged cells, and its copy says the same.
    grid.cellSelection = 'range';
    grid.ranges = [{ startRow: 8999, endRow: 9002, startColumn: 'region', endColumn: 'qty' }];
    await grid.whenIdle();
    expect(grid.ranges[0]).to.deep.equal({
      startRow: 8192,
      endRow: 9999,
      startColumn: 'region',
      endColumn: 'qty',
    });
    const event = new ClipboardEvent('copy', {
      bubbles: true,
      composed: true,
      cancelable: true,
      clipboardData: new DataTransfer(),
    });
    (grid.getCellElement(0, 'qty') as HTMLElement).dispatchEvent(event);
    const text = (event.clipboardData as DataTransfer).getData('text/plain');
    expect(text.split('\n').length).to.equal(1808);
    const table = new DOMParser()
      .parseFromString((event.clipboardData as DataTransfer).getData('text/html'), 'text/html')
      .querySelector('table') as HTMLTableElement;
    const shape = (index: number) =>
      [...table.rows[index].cells].map((cell) => `${cell.rowSpan}x${cell.colSpan}`).join(' ');
    expect(table.rows.length).to.equal(1808);
    expect(shape(0)).to.equal('1808x1 808x1 1x1');
    expect(shape(1)).to.equal('1x1');
    expect(shape(808)).to.equal('1x2');
    expect(shape(809)).to.equal('999x1 1x1');
  });
});

describe('<ae-grid> cell spanning: columns beyond the caps keep plain cells', () => {
  it('colSpan rules beyond 4,096 per row are ignored from the column that crosses the cap', async () => {
    const columns: AeGridColumn[] = [];
    for (let c = 0; c < 210; c++) {
      columns.push({ id: `c${c}`, width: 90, colSpan: { rules: rules(20, 'wide') } });
    }
    const data: Row[] = [];
    for (let i = 0; i < 50; i++) data.push({ id: i, kind: i === 3 ? 'wide' : 'row' });
    let grid!: AeGrid;
    const seen = await warnings(async () => {
      grid = await mount({ columns, data, rowId: 'id' });
      await frame();
    });
    expect(seen.filter((text) => text.includes('colSpan'))).to.deep.equal([
      '[ae-grid] colSpan: the columns have more than 4096 rules and fields in all; the colSpan of "c204" and of the columns after it is ignored',
    ]);
    // 204 columns of 20 rules are 4,080 tests: those span, the six after them do not.
    expect(grid.getCellSpan(3, 'c1')?.columnId).to.equal('c0');
    expect(grid.getCellSpan(3, 'c203')?.columnId).to.equal('c202');
    expect(grid.getCellSpan(3, 'c205')).to.deep.equal({
      rowIndex: 3,
      columnId: 'c205',
      rowSpan: 1,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(3, 'c209')?.columnSpan).to.equal(1);
  });

  it('merging columns beyond 4,096 compared values per row are plain', async () => {
    const columns: AeGridColumn[] = [];
    const within = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'];
    for (let c = 0; c < 460; c++) {
      columns.push({ id: `c${c}`, field: 'same', width: 90, rowSpan: { within } });
    }
    const data: Row[] = [];
    for (let i = 0; i < 80; i++) data.push({ id: i, same: 'x' });
    let grid!: AeGrid;
    const seen = await warnings(async () => {
      grid = await mount({ columns, data, rowId: 'id' });
      await frame();
    });
    // Nine values per column: 455 columns are 4,095, the next one would cross the cap.
    expect(seen.filter((text) => text.includes('values per row'))).to.deep.equal([
      '[ae-grid] rowSpan: the columns compare more than 4096 values per row; "c455" and the merging columns after it show plain cells',
    ]);
    // 4,095 reads per row: blocks of 64 rows.
    expect(grid.getCellSpan(70, 'c454')).to.deep.equal({
      rowIndex: 64,
      columnId: 'c454',
      rowSpan: 16,
      columnSpan: 1,
    });
    expect(grid.getCellSpan(70, 'c455')?.rowSpan).to.equal(1);
    expect(grid.getCellSpan(70, 'c459')?.rowSpan).to.equal(1);
  });
});
