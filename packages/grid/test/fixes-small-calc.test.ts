/**
 * A calculated column that is not on display and that nothing reads is not computed until it
 * is shown or read (large data: from 50,000 rows, where columns are computed in the Worker).
 * Whatever reads it then gets what a grid that computed it at once gets.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, root } from './helpers';

const DAY = 86_400_000;
const LARGE = 60_000;

function rowsOf(count: number): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < count; i++) {
    const placed = new Date(Date.UTC(2020, 0, 1) + ((i * 7) % 1500) * DAY);
    rows.push({
      id: i,
      name: `Name ${i % 97}`,
      amount: (i * 37) % 1009,
      placed: i % 211 === 0 ? null : placed.toISOString().slice(0, 10),
    });
  }
  return rows;
}

const BASE = [
  { id: 'id', type: 'number' as const, width: 90 },
  { id: 'name', width: 140 },
  { id: 'amount', type: 'number' as const, width: 110 },
  { id: 'placed', type: 'date' as const, width: 130 },
];
const DUE = { id: 'due', type: 'date' as const, formula: `[placed] + ${30 * DAY}`, width: 130 };
const TWICE = { id: 'twice', type: 'number' as const, formula: '[amount] * 2', width: 110 };

/** The columns with the calculated ones hidden or not. */
const columnsOf = (hidden: boolean, more: Array<Record<string, unknown>> = []) => [
  ...BASE,
  { ...DUE, hidden },
  { ...TWICE, hidden },
  ...more,
];

/**
 * How many calculated columns the grid had its Worker compute: the requests for the first rows
 * of a column. (This reads the messages between the grid and its Worker, which are no public
 * interface: nothing else says whether a column nobody sees was computed.)
 */
function workerLog(): { computed: () => number; restore: () => void } {
  const native = Worker.prototype.postMessage;
  let computed = 0;
  Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
    const message = args[0] as { t?: string; spec?: { from?: number } } | null;
    if (message && message.t === 'calc' && message.spec?.from === 0) computed++;
    return (native as (...rest: unknown[]) => void).apply(this, args);
  } as typeof Worker.prototype.postMessage;
  return {
    computed: () => computed,
    restore: () => {
      Worker.prototype.postMessage = native;
    },
  };
}

const cellText = (grid: AeGrid, row: number, columnId: string) =>
  grid.getCellElement(row, columnId)?.textContent ?? null;

/** The first rows of the view: ids, and what the cells of some columns show. */
function shown(grid: AeGrid, columnIds: readonly string[]): string {
  const lines: string[] = [];
  for (let row = 0; row < 8; row++) {
    lines.push(
      [
        String(grid.getRowIds(row, row + 1)[0]),
        ...columnIds.map((id) => cellText(grid, row, id)),
      ].join('|'),
    );
  }
  return `${grid.getAttribute('aria-rowcount')}\n${lines.join('\n')}`;
}

describe('ae-grid small fixes: a calculated column that is not on display', () => {
  const large = rowsOf(LARGE);
  let log: ReturnType<typeof workerLog>;

  beforeEach(() => {
    log = workerLog();
  });
  afterEach(() => {
    log.restore();
  });

  const gridOf = async (
    hidden: boolean,
    props: Record<string, unknown> = {},
    more: Array<Record<string, unknown>> = [],
  ) => {
    const grid = await mount(
      { columns: columnsOf(hidden, more), data: large.map((row) => ({ ...row })), ...props },
      { width: 900, height: 400 },
    );
    await grid.whenIdle();
    return grid;
  };

  it('is not computed while nothing reads it, and the grid is not busy for it', async () => {
    const grid = await gridOf(true);
    expect(log.computed()).to.equal(0);
    expect(grid.hasAttribute('aria-busy')).to.equal(false);
    expect(cellText(grid, 0, 'placed')).to.not.equal(null);
    // Sorting and filtering by other columns read nothing of it either.
    grid.sort = [{ column: 'amount', direction: 'desc' }];
    grid.filters = { name: { kind: 'text', op: 'contains', value: 'Name 1' } };
    await grid.whenIdle();
    expect(log.computed()).to.equal(0);
  });

  it('is computed at once when it is on display, as before', async () => {
    await gridOf(false);
    expect(log.computed()).to.equal(2);
  });

  it('is computed when it is shown, with the grid busy meanwhile, and shows what a grid that computed it at once shows', async () => {
    const eager = await gridOf(false);
    const expected = shown(eager, ['due', 'twice']);
    eager.remove();
    const before = log.computed();
    const grid = await gridOf(true);
    expect(log.computed()).to.equal(before);
    grid.columns = columnsOf(false);
    await grid.updateComplete;
    // The cells on display are there with the column; the column itself is on its way.
    expect(cellText(grid, 1, 'twice')).to.equal('74');
    await new Promise((resolve) => queueMicrotask(() => resolve(null)));
    await grid.updateComplete;
    expect(grid.getAttribute('aria-busy')).to.equal('true');
    await grid.whenIdle();
    expect(grid.hasAttribute('aria-busy')).to.equal(false);
    expect(log.computed()).to.equal(before + 2);
    expect(shown(grid, ['due', 'twice'])).to.equal(expected);
  });

  it('computes only the column that is shown', async () => {
    const grid = await gridOf(true);
    grid.columns = [...BASE, { ...DUE, hidden: true }, { ...TWICE, hidden: false }];
    await grid.whenIdle();
    expect(log.computed()).to.equal(1);
    expect(cellText(grid, 1, 'twice')).to.equal('74');
    grid.columns = [...BASE, { ...DUE, hidden: false }, { ...TWICE, hidden: false }];
    await grid.whenIdle();
    expect(log.computed()).to.equal(2);
    expect(cellText(grid, 1, 'due')).to.equal('Feb 7, 2020');
  });

  // A reader, what it does, and how many of the two hidden columns it reads.
  const READERS: Array<[string, (grid: AeGrid) => void, number]> = [
    [
      'a sort',
      (grid) => {
        grid.sort = [
          { column: 'due', direction: 'desc' },
          { column: 'id', direction: 'asc' },
        ];
      },
      1,
    ],
    [
      'a column filter',
      (grid) => {
        grid.filters = { due: { kind: 'date', op: 'after', value: '2023-06-30' } };
      },
      1,
    ],
    [
      'a number filter and a sort by another column',
      (grid) => {
        grid.filters = { twice: { kind: 'number', op: 'gt', value: 1900 } };
        grid.sort = [{ column: 'amount', direction: 'asc' }];
      },
      1,
    ],
    [
      'the quick filter over all columns',
      (grid) => {
        grid.quickFilter = '2016';
      },
      2,
    ],
    [
      'grouping',
      (grid) => {
        grid.group = [{ column: 'twice' }];
      },
      1,
    ],
  ];

  for (const [name, read, columns] of READERS) {
    it(`is computed for ${name}, with the result of a grid that computed it at once`, async () => {
      const eager = await gridOf(false);
      const plain = shown(eager, ['amount', 'placed']);
      read(eager);
      await eager.whenIdle();
      const expected = shown(eager, ['amount', 'placed']);
      eager.remove();
      const grid = await gridOf(true);
      const before = log.computed();
      read(grid);
      await grid.whenIdle();
      expect(log.computed()).to.equal(before + columns);
      expect(shown(grid, ['amount', 'placed'])).to.equal(expected);
      // The reader read something: the view is not the one of the rows as they came.
      expect(expected).to.not.equal(plain);
    });
  }

  it('is computed for the aggregate of a group, which holds the sum of its rows', async () => {
    const columns = [
      ...BASE,
      { ...DUE, hidden: true },
      { ...TWICE, hidden: true, aggregate: 'sum' },
    ];
    const grid = await mount(
      { columns, data: large.map((row) => ({ ...row })) },
      { width: 900, height: 400 },
    );
    await grid.whenIdle();
    expect(log.computed()).to.equal(0);
    grid.group = [{ column: 'name' }];
    await grid.whenIdle();
    expect(log.computed()).to.equal(1);
    let sum = 0;
    for (const row of large) if (row.name === 'Name 0') sum += (row.amount as number) * 2;
    const info = grid.getRow(0) as {
      kind: string;
      group: { text: string; aggregates: Record<string, unknown> };
    };
    expect(info.kind).to.equal('group');
    expect(info.group.text).to.equal('Name 0');
    expect(info.group.aggregates.twice).to.equal(sum);
  });

  it('is computed when a detail panel shows a cell of it, and that cell is there at once', async () => {
    const detail = { template: 'keyValue', fields: ['due', 'twice'] };
    const grid = await gridOf(true, { rowId: 'id', detail });
    expect(log.computed()).to.equal(0);
    grid.setDetailExpanded(3, true);
    await grid.updateComplete;
    const values = () =>
      [...root(grid).querySelectorAll('[part="detail-value"]')]
        .map((el) => el.textContent)
        .join('|');
    expect(values()).to.equal('Feb 21, 2020|222');
    await new Promise((resolve) => queueMicrotask(() => resolve(null)));
    await grid.updateComplete;
    expect(grid.getAttribute('aria-busy')).to.equal('true');
    await grid.whenIdle();
    expect(grid.hasAttribute('aria-busy')).to.equal(false);
    expect(log.computed()).to.equal(2);
    expect(values()).to.equal('Feb 21, 2020|222');
  });

  it('is computed from the start when a column on display reads it', async () => {
    const after = { id: 'after', type: 'number', formula: '[twice] + 1', width: 110 };
    const eager = await gridOf(false, {}, [after]);
    const expected = shown(eager, ['after']);
    eager.remove();
    const before = log.computed();
    const grid = await gridOf(true, {}, [after]);
    // `twice` and `after` were computed, `due` was not.
    expect(before).to.equal(3);
    expect(log.computed()).to.equal(before + 2);
    expect(shown(grid, ['after'])).to.equal(expected);
    expect(cellText(grid, 3, 'after')).to.equal(String(((3 * 37) % 1009) * 2 + 1));
  });

  it('is in an export made right after it is shown, as in the file of a grid that computed it at once', async () => {
    const eager = await gridOf(false);
    const expected = await (await eager.exportCsv()).text();
    eager.remove();
    const grid = await gridOf(true);
    const before = log.computed();
    grid.columns = columnsOf(false);
    const text = await (await grid.exportCsv()).text();
    expect(text.length).to.equal(expected.length);
    expect(text === expected).to.equal(true);
    expect(text.split('\r\n')[2]).to.equal('1,Name 1,37,2020-01-08,2020-02-07,74');
    expect(log.computed()).to.equal(before + 2);
  });

  it('is computed when a chart reads it, and the chart is the one of a grid that computed it at once', async () => {
    const charts = [{ id: 'c', type: 'bar', category: 'name', series: ['twice'] }];
    const eager = await gridOf(false, { charts });
    const expected = JSON.stringify(await eager.getChartData('c'));
    eager.remove();
    const before = log.computed();
    const grid = await gridOf(true, { charts });
    const data = JSON.stringify(await grid.getChartData('c'));
    expect(data.length).to.be.greaterThan(500);
    expect(data === expected).to.equal(true);
    await grid.whenIdle();
    // The series column, and not the other one.
    expect(log.computed()).to.equal(before + 1);
  });

  it('shows the edits made while it was not computed', async () => {
    const edits = [
      { rowId: 1, columnId: 'amount', value: 500 },
      { rowId: 2, columnId: 'placed', value: '2030-01-01' },
    ];
    const eager = await gridOf(false, { rowId: 'id' });
    eager.applyEdits(edits);
    await eager.whenIdle();
    const expected = shown(eager, ['due', 'twice']);
    eager.remove();
    const grid = await gridOf(true, { rowId: 'id' });
    grid.applyEdits(edits);
    await grid.whenIdle();
    grid.columns = columnsOf(false);
    await grid.whenIdle();
    expect(cellText(grid, 1, 'twice')).to.equal('1000');
    expect(cellText(grid, 2, 'due')).to.equal('Jan 31, 2030');
    expect(shown(grid, ['due', 'twice'])).to.equal(expected);
  });

  it('reports what only computing finds when the column is computed', async () => {
    // An integer beyond 2^53 in a column the formula reads: found when the column is read.
    const data = large.map((row, index) =>
      index === 5 ? { ...row, amount: 9007199254740993n } : { ...row },
    );
    const reports: string[] = [];
    const grid = await mount({ columns: columnsOf(true), data: [] }, { width: 900, height: 400 });
    grid.addEventListener('ae-grid-formula-issues', (event) => {
      const detail = (event as CustomEvent<{ issues: Array<{ columnId: string; code: string }> }>)
        .detail;
      reports.push(detail.issues.map((issue) => `${issue.columnId}:${issue.code}`).join(','));
    });
    grid.data = data;
    await grid.whenIdle();
    expect(reports).to.deep.equal([]);
    expect(grid.formulaIssues.length).to.equal(0);
    grid.columns = columnsOf(false);
    await grid.whenIdle();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await grid.whenIdle();
    expect(reports).to.deep.equal(['twice:big-integer']);
    expect(cellText(grid, 0, 'twice')).to.equal(cellText(grid, 1, 'twice'));
    expect(root(grid).querySelector('[data-formula-error]')).to.not.equal(null);
  });

  it('small data is computed at once, hidden or not', async () => {
    const small = rowsOf(200);
    const eager = await mount(
      { columns: columnsOf(false), data: small },
      { width: 900, height: 400 },
    );
    const expected = shown(eager, ['due', 'twice']);
    eager.remove();
    const grid = await mount(
      { columns: columnsOf(true), data: small },
      { width: 900, height: 400 },
    );
    grid.columns = columnsOf(false);
    await grid.updateComplete;
    // Nothing is left to compute when the column is shown: not busy, and no Worker either.
    expect(grid.hasAttribute('aria-busy')).to.equal(false);
    expect(shown(grid, ['due', 'twice'])).to.equal(expected);
    expect(log.computed()).to.equal(0);
  });
});
