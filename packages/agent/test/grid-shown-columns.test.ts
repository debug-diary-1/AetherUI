import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { renderAgentUi, validateAgentUi } from '../src/index';

defineAeGrid();

/**
 * Merged cells are bounded by the columns the grid lays out. The validator follows the grid on
 * which columns those are: every case here is decided twice, by the validator and by a grid
 * that is given the same properties, and the two must agree.
 *
 * The sheet: 5,000 rows with one region, a `region` column that merges them, and columns `w0`,
 * `w1`, ... whose cells cover the next column. With 31 of those in the layout a row costs the
 * grid 32 checks and one merged cell covers all 5,000 rows; with 32 it costs 33 and the grid
 * cuts the cell at 4,096 rows, which is where the validator refuses the document.
 */
const ROWS = 5000;
const list = <T>(length: number, item: (index: number) => T): T[] =>
  Array.from({ length }, (_, i) => item(i));
const rows = list(ROWS, (index) => ({ id: `r${index}`, region: 'North' }));
type Column = Record<string, unknown> & { id: string };
const sheet = (wide: number, change: (column: Column) => Column = (column) => column) => ({
  ariaLabel: 'Sheet',
  rowId: 'id',
  columns: [
    { id: 'id' },
    { id: 'region', rowSpan: true },
    ...list(wide, (index) => ({ id: `w${index}`, colSpan: 2 })),
    { id: 'plain' },
    { id: 'end' },
  ].map((column) => change(column)),
  data: rows,
});
const hide =
  (...ids: string[]) =>
  (column: Column) =>
    ids.includes(column.id) ? { ...column, hidden: true } : column;
const group = (id: string, children: unknown[], extra: Record<string, unknown> = {}) => ({
  id,
  children,
  ...extra,
});

interface Case {
  name: string;
  props: Record<string, unknown>;
  /** Columns with `colSpan` in the grid's layout. */
  shown: number;
}

const cases: Case[] = [
  { name: 'every column shown, 31 wide', props: sheet(31), shown: 31 },
  { name: 'every column shown, 32 wide', props: sheet(32), shown: 32 },
  { name: 'one of 32 hidden by the column', props: sheet(32, hide('w7')), shown: 31 },
  { name: 'two of 33 hidden by the column', props: sheet(33, hide('w0', 'w32')), shown: 31 },
  { name: 'one of 33 hidden by the column', props: sheet(33, hide('w4')), shown: 32 },
  {
    name: 'a column that is not wide hidden',
    props: sheet(32, hide('plain')),
    shown: 32,
  },
  {
    name: 'one of 32 hidden by the view',
    props: { ...sheet(32), view: { hidden: ['w3'] } },
    shown: 31,
  },
  {
    name: 'hidden by the column, shown again by a view that lists other hidden columns',
    props: { ...sheet(32, hide('w3')), view: { hidden: ['plain'] } },
    shown: 32,
  },
  {
    name: 'hidden by the column, shown again by a view that hides nothing',
    props: { ...sheet(32, hide('w3')), view: { hidden: [] } },
    shown: 32,
  },
  {
    name: 'hidden by the column and a view without a list of hidden columns',
    props: { ...sheet(32, hide('w3')), view: { sort: [{ column: 'id', direction: 'asc' }] } },
    shown: 31,
  },
  {
    name: 'a folded group keeps its first column',
    props: {
      ...sheet(32),
      columnGroups: [group('pair', ['w5', 'w6'], { collapsible: true })],
      view: { collapsedColumnGroups: ['pair'] },
    },
    shown: 31,
  },
  {
    name: 'a group that is not folded',
    props: { ...sheet(32), columnGroups: [group('pair', ['w5', 'w6'], { collapsible: true })] },
    shown: 32,
  },
  {
    name: 'a group that cannot be folded, listed as folded',
    props: {
      ...sheet(32),
      columnGroups: [group('pair', ['w5', 'w6'])],
      view: { collapsedColumnGroups: ['pair'] },
    },
    shown: 32,
  },
  {
    name: 'a folded group keeps the columns it names',
    props: {
      ...sheet(34),
      columnGroups: [
        group('four', ['w1', 'w2', 'w3', 'w4'], { collapsible: true, collapsedShows: ['w4'] }),
      ],
      view: { collapsedColumnGroups: ['four'] },
    },
    shown: 31,
  },
  {
    name: 'a folded group whose named column is hidden keeps its first shown column',
    props: {
      ...sheet(33, hide('w4')),
      columnGroups: [
        group('four', ['w1', 'w2', 'w3', 'w4'], { collapsible: true, collapsedShows: ['w4'] }),
      ],
      view: { collapsedColumnGroups: ['four'] },
    },
    shown: 30,
  },
  {
    name: 'a folded group keeps the plain column that comes first in the view',
    props: {
      ...sheet(32),
      columnGroups: [group('mixed', ['w9', 'plain'], { collapsible: true })],
      view: { collapsedColumnGroups: ['mixed'], columnOrder: ['plain', 'id', 'region'] },
    },
    shown: 31,
  },
  {
    name: 'the same group in the order of the document keeps the wide column',
    props: {
      ...sheet(32),
      columnGroups: [group('mixed', ['w9', 'plain'], { collapsible: true })],
      view: { collapsedColumnGroups: ['mixed'] },
    },
    shown: 32,
  },
  {
    name: 'a folded group inside a folded group',
    props: {
      ...sheet(34),
      columnGroups: [
        group('outer', [group('inner', ['w0', 'w1'], { collapsible: true }), 'w2', 'w3'], {
          collapsible: true,
        }),
      ],
      view: { collapsedColumnGroups: ['outer', 'inner'] },
    },
    shown: 31,
  },
  {
    name: 'a folded group inside a group that is open',
    props: {
      ...sheet(33),
      columnGroups: [
        group('outer', [group('inner', ['w0', 'w1'], { collapsible: true }), 'w2', 'w3'], {
          collapsible: true,
        }),
      ],
      view: { collapsedColumnGroups: ['inner'] },
    },
    shown: 32,
  },
  {
    name: 'a column listed in two groups belongs to the first',
    props: {
      ...sheet(32),
      columnGroups: [
        group('first', ['w0', 'w1']),
        group('second', ['w1', 'w2'], { collapsible: true }),
      ],
      view: { collapsedColumnGroups: ['second'] },
    },
    shown: 32,
  },
  {
    name: 'hidden columns and a folded group together',
    props: {
      ...sheet(36, hide('w30', 'w31')),
      columnGroups: [group('many', ['w10', 'w11', 'w12', 'w13'], { collapsible: true })],
      view: { collapsedColumnGroups: ['many'] },
    },
    shown: 31,
  },
];

const verdict = (props: Record<string, unknown>): string => {
  const result = validateAgentUi({ version: '1', root: { component: 'ae-grid', props } });
  return result.ok
    ? ''
    : result.issues.map((issue) => `${issue.code} ${issue.path}: ${issue.message}`).join('; ');
};

describe('@aetherui-kit/agent with <ae-grid>: merged cells and the columns the view shows', () => {
  let surface: HTMLElement;
  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:1000px;height:400px';
    document.body.append(surface);
  });
  afterEach(() => surface.remove());

  /** A grid the page made itself, given the properties as they are, the view last. */
  async function direct(props: Record<string, unknown>): Promise<AeGrid> {
    const element = document.createElement('ae-grid') as AeGrid;
    const { view, ...rest } = props;
    Object.assign(element, rest);
    if (view !== undefined) Object.assign(element, { view });
    surface.append(element);
    await element.whenIdle();
    return element;
  }
  /** Rows the merged cell that starts in the first row covers. */
  const covered = (element: AeGrid): number => element.getCellSpan(0, 'region')?.rowSpan ?? 1;

  for (const { name, props, shown } of cases) {
    it(`${name}: ${shown} wide columns in the layout`, async function () {
      this.timeout(30_000);
      const element = await direct(props);
      const rowsCovered = covered(element);
      expect(rowsCovered, 'rows of the merged cell').to.equal(shown <= 31 ? ROWS : 4096);

      // The validator accepts the document exactly when the grid keeps the cell whole.
      const said = verdict(props);
      if (rowsCovered === ROWS) expect(said).to.equal('');
      else {
        expect(said).to.match(/^limit-exceeded \$\.root\.props\.columns\[1\]\.rowSpan: /);
        expect(said).to.contain(`${shown + 1} checks for every row here`);
        expect(said).to.contain(`${shown} to test "colSpan" rules and fields`);
      }
    });
  }

  it('agrees with the grid on 60 layouts drawn at random', async function () {
    this.timeout(120_000);
    // A small generator with a fixed seed: the same layouts on every run.
    let state = 20_260_117;
    const next = (below: number): number => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      return state % below;
    };
    const pick = <T>(from: readonly T[], count: number): T[] => {
      const rest = [...from];
      const out: T[] = [];
      while (out.length < count && rest.length > 0) out.push(rest.splice(next(rest.length), 1)[0]);
      return out;
    };
    let accepted = 0;
    let refusedCount = 0;
    for (let round = 0; round < 60; round += 1) {
      const wide = 29 + next(10);
      const ids = ['plain', 'end', ...list(wide, (index) => `w${index}`)];
      const props: Record<string, unknown> = sheet(wide, hide(...pick(ids, next(5))));
      const view: Record<string, unknown> = {};
      if (next(3) === 0) view.hidden = pick(ids, next(6));
      // `id` stays in front of `region`: a wide column there would cover the merging cells
      // themselves, which is a layout the sheet is not about.
      if (next(3) === 0) view.columnOrder = pick(ids, 2 + next(8));
      if (next(4) !== 0) {
        // Up to three groups over separate columns, one of them with a group inside it.
        const members = pick(ids, 12);
        const groups = list(1 + next(3), (index) => {
          const own = members.slice(index * 4, index * 4 + 4);
          const children: unknown[] =
            next(3) === 0
              ? [
                  group(`inner${index}`, own.slice(0, 2), { collapsible: next(4) !== 0 }),
                  ...own.slice(2),
                ]
              : own;
          return group(`g${index}`, children, {
            ...(next(4) !== 0 ? { collapsible: true } : {}),
            ...(next(3) === 0 ? { collapsedShows: pick(own, 1 + next(2)) } : {}),
          });
        });
        props.columnGroups = groups;
        const names = groups.flatMap((entry, index) => [entry.id, `inner${index}`]);
        const folded = pick(names, next(names.length + 1)).filter((name) =>
          JSON.stringify(groups).includes(`"id":"${name}"`),
        );
        if (folded.length > 0) view.collapsedColumnGroups = folded;
      }
      if (Object.keys(view).length > 0) props.view = view;

      const element = await direct(props);
      const whole = covered(element) === ROWS;
      element.remove();
      const said = verdict(props);
      expect(
        said === '',
        `round ${round}: ${said || 'accepted'}, grid covers ${whole ? 'all' : 'fewer'} rows; ${JSON.stringify({ view, columnGroups: props.columnGroups })}`,
      ).to.equal(whole);
      if (whole) accepted += 1;
      else refusedCount += 1;
    }
    // Both outcomes are well represented, so the agreement says something.
    expect(accepted).to.be.above(10);
    expect(refusedCount).to.be.above(10);
  });

  it('renders an accepted document with hidden wide columns as one merged cell', async function () {
    this.timeout(30_000);
    const props = sheet(40, hide(...list(9, (index) => `w${index * 4}`)));
    renderAgentUi(surface, { version: '1', root: { component: 'ae-grid', props } });
    const element = surface.querySelector('ae-grid') as AeGrid;
    await element.whenIdle();
    expect(covered(element)).to.equal(ROWS);
  });

  it('counts a hidden column again when the user shows it, as the grid does', async function () {
    this.timeout(30_000);
    const props = sheet(41, hide(...list(10, (index) => `w${index * 3}`)));
    expect(verdict(props)).to.equal('');
    const warned: string[] = [];
    const warn = console.warn;
    console.warn = (...parts: unknown[]) => warned.push(parts.join(' '));
    try {
      const element = await direct(props);
      expect(covered(element)).to.equal(ROWS);
      // The user shows the column: the grid bounds the new layout and says so on the console.
      element.view = { ...element.view, hidden: [] };
      await element.whenIdle();
      expect(covered(element)).to.equal(4096);
      expect(element.getCellSpan(ROWS - 1, 'region')).to.deep.include({
        rowIndex: 4096,
        rowSpan: ROWS - 4096,
      });
      expect(warned.join('\n')).to.contain(
        // The grid says each such sentence once, so this one has a count no other test here has.
        'rowSpan: with 1 merging columns and 41 colSpan rules a merged cell covers at most 4096 rows',
      );
      // The view the grid reports for that state is one the validator refuses with the columns.
      expect(verdict({ ...props, view: { hidden: [] } })).to.match(/^limit-exceeded /);
    } finally {
      console.warn = warn;
    }
  });

  it('counts every column of a pivot and no column without one that merges', () => {
    // In pivot mode the grid lays out generated columns: every column of the document counts.
    const pivot = { rows: [{ column: 'region' }], values: [{ column: 'id', aggregate: 'count' }] };
    expect(verdict({ ...sheet(32, hide('w7')), pivot })).to.match(/^limit-exceeded /);
    expect(verdict({ ...sheet(31, hide('w7')), pivot })).to.equal('');
    // A hidden merging column merges nothing, so the wide columns cut no cell.
    expect(verdict(sheet(60, hide('region')))).to.equal('');
    expect(verdict({ ...sheet(60), view: { hidden: ['region'] } })).to.equal('');
  });

  it('counts the column span rules of the columns in the layout towards their limit', () => {
    const rule = { when: { kind: 'text', op: 'equals', value: 'wide' }, span: 2 };
    // 196 columns of 20 rules and a field: 4,116 rules and fields, 20 over the limit.
    const ruled = (change: (column: Column) => Column = (column) => column) => ({
      ariaLabel: 'Sheet',
      rowId: 'id',
      columns: [
        { id: 'id' },
        ...list(196, (index) => ({
          id: `w${index}`,
          colSpan: { field: 'n', rules: list(20, () => rule) },
        })),
        { id: 'end' },
      ].map((column) => change(column)),
      data: [{ id: 'r1', n: 1 }],
    });
    expect(verdict(ruled())).to.match(
      /^limit-exceeded \$\.root\.props\.columns\[196\]\.colSpan: The columns a grid shows have at most 4,096 /,
    );
    expect(verdict(ruled(hide('w10')))).to.equal('');
    expect(verdict({ ...ruled(), view: { hidden: ['w10', 'end'] } })).to.equal('');
    expect(verdict({ ...ruled(hide('w10')), view: { hidden: [] } })).to.match(/^limit-exceeded /);
  });
});
