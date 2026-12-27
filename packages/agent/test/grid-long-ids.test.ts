import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { validateAgentUi } from '../src/index';

defineAeGrid();

/**
 * The grid keeps the first 200 UTF-16 units of a column id and compares the ids a view lists
 * as they are written. A character outside the Basic Multilingual Plane is two units, so an id
 * of 101 such characters is 101 characters and 202 units: the grid would keep a shorter id than
 * the document wrote, and the view's references to the written id would name no column. The
 * validator refuses such an id, so the ids it reasons about are the ids the grid has.
 *
 * The sheet is the one of the shown-columns tests: 5,000 rows merged by `region`, and wide
 * columns of which 31 leave the merged cell whole and 32 make the grid cut it at 4,096 rows.
 */
const ROWS = 5000;
const list = <T>(length: number, item: (index: number) => T): T[] =>
  Array.from({ length }, (_, i) => item(i));
const rows = list(ROWS, (index) => ({ id: `r${index}`, region: 'North' }));
const astral = (count: number): string => '\u{1F9ED}'.repeat(count);
const sheet = (wide: number, longId: string) => ({
  ariaLabel: 'Sheet',
  rowId: 'id',
  columns: [
    { id: 'id' },
    { id: 'region', rowSpan: true },
    ...list(wide, (index) => ({ id: index === 3 ? longId : `w${index}`, colSpan: 2 })),
    { id: 'plain' },
    { id: 'end' },
  ],
  data: rows,
});
const issues = (props: Record<string, unknown>) => {
  const result = validateAgentUi({ version: '1', root: { component: 'ae-grid', props } });
  return result.ok ? [] : result.issues.map((issue) => `${issue.code} ${issue.path}`);
};

describe('@aetherui-kit/agent with <ae-grid>: column ids as long as the grid keeps them', () => {
  let surface: HTMLElement;
  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:1000px;height:400px';
    document.body.append(surface);
  });
  afterEach(() => surface.remove());

  async function direct(props: Record<string, unknown>): Promise<AeGrid> {
    const element = document.createElement('ae-grid') as AeGrid;
    const { view, ...rest } = props;
    Object.assign(element, rest);
    if (view !== undefined) Object.assign(element, { view });
    surface.append(element);
    await element.whenIdle();
    return element;
  }
  const covered = (element: AeGrid): number => element.getCellSpan(0, 'region')?.rowSpan ?? 1;
  const ids = (element: AeGrid): string[] =>
    (element.columns as { id: string }[]).map((column) => column.id);

  it('accepts an id of 200 units, which the grid keeps and a view can hide', async function () {
    this.timeout(30_000);
    const id = astral(100);
    expect(id.length).to.equal(200);
    const props = { ...sheet(32, id), view: { hidden: [id] } };
    const element = await direct(props);
    expect(covered(element)).to.equal(ROWS);
    expect(issues(props)).to.deep.equal([]);
  });

  it('refuses an id of 101 characters in 202 units, which the grid would cut', async function () {
    this.timeout(30_000);
    const id = astral(101);
    expect([...id].length).to.equal(101);
    expect(id.length).to.equal(202);
    const props = { ...sheet(32, id), view: { hidden: [id] } };

    // The grid: the reference of the view names no column, so the column stays, and the
    // merged cell is cut.
    const element = await direct(props);
    expect(covered(element)).to.equal(4096);
    expect(element.view.hidden ?? []).to.not.include(id);

    // The validator does not accept the document as one whose column is hidden.
    expect(issues(props)).to.include('limit-exceeded $.root.props.columns[5].id');
  });

  it('refuses an id whose 200th unit is the first half of a character', () => {
    const id = `a${astral(100)}`;
    expect(id.length).to.equal(201);
    expect(issues(sheet(4, id))).to.deep.equal(['limit-exceeded $.root.props.columns[5].id']);
    const whole = `a${astral(99)}b`;
    expect(whole.length).to.equal(200);
    expect(issues(sheet(4, whole))).to.deep.equal([]);
  });

  it('refuses the same length where a document refers to a column', () => {
    const id = astral(101);
    const base = sheet(4, 'w3');
    const refused = (props: Record<string, unknown>): string[] =>
      issues({ ...base, ...props }).filter((issue) => issue.startsWith('limit-exceeded'));
    expect(refused({ view: { hidden: [id] } })).to.deep.equal([
      'limit-exceeded $.root.props.view.hidden[0]',
    ]);
    expect(refused({ view: { columnOrder: [id] } })).to.deep.equal([
      'limit-exceeded $.root.props.view.columnOrder[0]',
    ]);
    expect(refused({ columnGroups: [{ id: 'g', children: [id] }] })).to.deep.equal([
      'limit-exceeded $.root.props.columnGroups[0].children[0]',
    ]);
    expect(refused({ columns: [{ id: 'id' }, { field: id }] })).to.deep.equal([
      'limit-exceeded $.root.props.columns[1].field',
    ]);
    expect(refused({ view: { columnWidths: { [id]: 120 } } })).to.have.length(1);
  });

  it('refuses group ids that the grid would cut to the same id', async function () {
    this.timeout(30_000);
    // 201 units each, different in the last one: the grid keeps 200 and has one group.
    const first = `${astral(100)}a`;
    const second = `${astral(100)}b`;
    const groups = (a: string, b: string) => ({
      ...sheet(32, 'w3'),
      columnGroups: [
        { id: a, children: ['plain', 'end'], collapsible: true },
        { id: b, children: ['w5', 'w6'], collapsible: true },
      ],
      view: { collapsedColumnGroups: [b] },
    });

    // Short ids: the folded group leaves one wide column out and the cell stays whole.
    const short = groups('totals', 'pair');
    expect(covered(await direct(short))).to.equal(ROWS);
    expect(issues(short)).to.deep.equal([]);

    // Long ids: the grid ignores the second group, its columns stay, the cell is cut.
    const long = groups(first, second);
    expect(covered(await direct(long))).to.equal(4096);
    expect(issues(long)).to.deep.equal([
      'limit-exceeded $.root.props.columnGroups[0].id',
      'limit-exceeded $.root.props.columnGroups[1].id',
      'limit-exceeded $.root.props.view.collapsedColumnGroups[0]',
    ]);

    // 200 units are kept as written and fold.
    const kept = groups(`${astral(99)}xa`, `${astral(99)}xb`);
    expect(covered(await direct(kept))).to.equal(ROWS);
    expect(issues(kept)).to.deep.equal([]);
  });

  it('counts units for the other ids the grid measures in units', () => {
    const base = sheet(4, 'w3');
    const refused = (props: Record<string, unknown>): string[] =>
      issues({ ...base, ...props }).filter((issue) => issue.startsWith('limit-exceeded'));
    // 33 characters in 66 units, where the grid takes 64: within the limit of characters.
    const id = astral(33);
    const fits = astral(32);
    const chart = (name: string) => ({ charts: [{ id: name, series: ['amount'] }] });
    const amounts = {
      columns: [{ id: 'id' }, { id: 'amount', type: 'number' }],
      data: [{ id: 'r0', amount: 4 }],
    };
    expect(refused({ ...amounts, ...chart(id) })).to.deep.equal([
      'limit-exceeded $.root.props.charts[0].id',
    ]);
    expect(issues({ ...base, ...amounts, ...chart(fits) })).to.deep.equal([]);

    const menu = (name: string) => ({ contextMenu: { items: [{ id: name, label: 'Open' }] } });
    expect(refused(menu(id))).to.deep.equal([
      'limit-exceeded $.root.props.contextMenu.items[0].id',
    ]);
    expect(issues({ ...base, ...menu(fits) })).to.deep.equal([]);

    const button = (action: string) => ({
      columns: [{ id: 'id' }, { id: 'open', cell: { kind: 'button', action, label: 'Open' } }],
      data: [{ id: 'r0' }],
    });
    expect(refused(button(id))).to.deep.equal([
      'limit-exceeded $.root.props.columns[1].cell.action',
    ]);
    expect(issues({ ...base, ...button(fits) })).to.deep.equal([]);

    const note = (rowId: string) => ({ notes: [{ rowId, columnId: 'region', text: 'Checked' }] });
    expect(refused(note(astral(101)))).to.deep.equal([
      'limit-exceeded $.root.props.notes[0].rowId',
    ]);
    expect(issues({ ...base, ...note(astral(100)) })).to.deep.equal([]);
  });

  it('does not count the units of a column id the grid generates', () => {
    // A column of a pivot is named by the grid, with a limit of its own.
    const generated = `pivot:["${astral(110)}"]:amount:sum`;
    expect(generated.length).to.be.above(200);
    const base = {
      ariaLabel: 'Sheet',
      columns: [{ id: 'region' }, { id: 'year' }, { id: 'amount', type: 'number' }],
      data: [{ region: 'North', year: 2024, amount: 5 }],
      pivot: {
        rows: [{ column: 'region' }],
        columns: [{ column: 'year' }],
        values: [{ column: 'amount', aggregate: 'sum' }],
      },
    };
    expect(issues({ ...base, sort: [{ column: generated, direction: 'asc' }] })).to.deep.equal([]);
    expect(
      issues({ ...base, view: { hidden: [generated], columnWidths: { [generated]: 120 } } }),
    ).to.deep.equal([]);
    // The same text without the prefix is an id of the document, and counted.
    expect(issues({ ...base, view: { hidden: [astral(101)] } })).to.include(
      'limit-exceeded $.root.props.view.hidden[0]',
    );
  });

  it('keeps ordinary ids of any script', () => {
    for (const id of ['Umsatz (netto)', '売上高', 'x'.repeat(200), 'é'.repeat(200)])
      expect(issues(sheet(4, id)), id.slice(0, 12)).to.deep.equal([]);
    expect(issues(sheet(4, 'x'.repeat(201)))).to.deep.equal([
      'limit-exceeded $.root.props.columns[5].id',
    ]);
  });
});
