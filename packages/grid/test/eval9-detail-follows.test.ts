/**
 * An open detail belongs to its row: it goes with the row through a move, a sort and new data,
 * shows what the row holds now, and closes when the row has left the data. Field lists and
 * nested grids, of rows the grid holds and of details a server delivers.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridDetailToggleEventDetail } from '../src/index';
import { mount, press, root } from './helpers';
import { mouseDown, mouseTo, mouseUp, pause, touchEnd, touchMove, touchStart } from './input';
import { FakeServer, settle } from './server-fake';
import type { Row } from './server-fake';

interface Leg {
  no: number;
  place: string;
}
interface Trip {
  id: string;
  name: string;
  km: number;
  legs: Leg[];
}

const trips = (count: number, mark = ''): Trip[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `t${i}`,
    name: `trip ${i}${mark}`,
    km: i * 10,
    legs: [
      { no: 1, place: `place ${i}a${mark}` },
      { no: 2, place: `place ${i}b${mark}` },
    ],
  }));

const columns = [
  { id: 'id', width: 80 },
  { id: 'name', width: 140 },
  { id: 'km', type: 'number' as const, width: 80 },
];
const FIELDS = { template: 'keyValue', fields: ['name', 'km'] };
const NESTED = { field: 'legs', columns: [{ id: 'no' }, { id: 'place' }], rowId: 'no' };
const KINDS: Array<['fields' | 'grid', Record<string, unknown>]> = [
  ['fields', FIELDS],
  ['grid', NESTED],
];

/** What a detail of trip `i` shows, as `shown()` reads it. */
const content = (kind: 'fields' | 'grid', i: number, mark = '') =>
  kind === 'fields'
    ? `name=trip ${i}${mark}; km=${i * 10}`
    : `place ${i}a${mark}, place ${i}b${mark}`;

/**
 * The details in the grid: for each rendered row that has one, the row's name cell and what the
 * detail shows (the fields of a list, the places of a nested grid).
 */
async function shown(grid: AeGrid): Promise<Array<[string, string]>> {
  await grid.whenIdle();
  const out: Array<[number, string, string]> = [];
  for (const rowEl of root(grid).querySelectorAll<HTMLElement>('[part~="body"] > [role="row"]')) {
    const regions = rowEl.querySelectorAll<HTMLElement>('[part="detail"]');
    if (regions.length === 0) continue;
    if (regions.length > 1) throw new Error('a row with two details');
    const name = rowEl.querySelector('[data-column-id="name"]')?.textContent ?? '';
    const nested = regions[0].querySelector('.detail-grid') as AeGrid | null;
    let text: string;
    if (nested) {
      await nested.whenIdle();
      const places: string[] = [];
      for (let i = 0; i < nested.rowCount; i++) {
        places.push(String((nested.getRow(i)?.data as Leg | undefined)?.place));
      }
      text = places.join(', ');
    } else {
      const labels = [...regions[0].querySelectorAll('[part="detail-label"]')];
      const values = [...regions[0].querySelectorAll('[part="detail-value"]')];
      text = labels.length
        ? labels.map((label, i) => `${label.textContent}=${values[i].textContent}`).join('; ')
        : (regions[0].textContent ?? '');
    }
    // A detail makes its row taller; a row without one is as tall as its cells.
    if (rowEl.getBoundingClientRect().height <= grid.rowHeight) {
      throw new Error('a detail in a row that has no room for it');
    }
    out.push([Number(rowEl.getAttribute('aria-rowindex')), name, text]);
  }
  // No row is tall without a detail.
  for (const rowEl of root(grid).querySelectorAll<HTMLElement>('[part~="body"] > [role="row"]')) {
    const tall = rowEl.getBoundingClientRect().height > grid.rowHeight;
    if (tall && !rowEl.querySelector('[part="detail"]')) {
      throw new Error('a row keeps the room of a detail it does not have');
    }
  }
  return out.sort((x, y) => x[0] - y[0]).map(([, name, text]) => [name, text]);
}

const names = (grid: AeGrid) => {
  const out: string[] = [];
  for (let i = 0; i < grid.rowCount; i++) {
    out.push(String((grid.getRow(i)?.data as Trip | undefined)?.name));
  }
  return out;
};
const open = (grid: AeGrid) => (grid.view as { detailExpanded?: unknown[] }).detailExpanded;

function toggles(grid: AeGrid): AeGridDetailToggleEventDetail[] {
  const log: AeGridDetailToggleEventDetail[] = [];
  grid.addEventListener('ae-grid-detail-toggle', (event) =>
    log.push((event as CustomEvent<AeGridDetailToggleEventDetail>).detail),
  );
  return log;
}

const handle = (grid: AeGrid, row: number) =>
  grid
    .getCellElement(row, 'ae-grid:rowdrag')
    ?.querySelector('[part="row-drag-handle"]') as HTMLElement;

type Pointer = 'mouse' | 'touch';

/**
 * Drag row `from` of a grid by its handle to a point of the page, with the real mouse or a real
 * touch, and wait for the end of the drag.
 */
async function dragTo(
  grid: AeGrid,
  from: number,
  to: [number, number],
  by: Pointer,
  steps = 6,
): Promise<void> {
  const start = handle(grid, from).getBoundingClientRect();
  const x = Math.round(start.left + start.width / 2);
  const y = Math.round(start.top + start.height / 2);
  const ended = new Promise<void>((resolve, reject) => {
    const late = setTimeout(() => reject(new Error('the drag did not end')), 5000);
    grid.addEventListener(
      'ae-grid-row-drag-end',
      () => {
        clearTimeout(late);
        resolve();
      },
      { once: true },
    );
  });
  if (by === 'mouse') await mouseDown(x, y);
  else await touchStart(x, y);
  for (let i = 1; i <= steps; i++) {
    const px = x + ((to[0] - x) * i) / steps;
    const py = y + ((to[1] - y) * i) / steps;
    if (by === 'mouse') await mouseTo(px, py);
    else await touchMove(px, py);
    await pause(16);
  }
  if (by === 'mouse') await mouseUp();
  else await touchEnd();
  await ended;
  await grid.whenIdle();
}

/** Drag row `from` by its handle into the upper half of row `onto` of the same grid. */
async function dragRow(grid: AeGrid, from: number, onto: number, by: Pointer): Promise<void> {
  const start = handle(grid, from).getBoundingClientRect();
  const target = (grid.getCellElement(onto, 'name') as HTMLElement).getBoundingClientRect();
  await dragTo(grid, from, [Math.round(start.left + 24), Math.round(target.top + 5)], by);
}

/** Two grid heights; the lower one is driven by touch. The touch runs come last. */
const VARIANTS: Array<[number, Pointer]> = [
  [560, 'mouse'],
  [430, 'touch'],
];

for (const [height, by] of VARIANTS) {
  const SIZE = { width: 520, height };
  const how = `${by}, ${height} px`;

  for (const [kind, detail] of KINDS) {
    describe(`ae-grid details (${kind}) follow their rows by row id (${how})`, () => {
      const make = async (props: Record<string, unknown> = {}) => {
        const grid = await mount(
          {
            columns,
            data: trips(9),
            rowId: 'id',
            rowDrag: true,
            editMode: 'apply',
            detail,
            ...props,
          },
          SIZE,
        );
        expect(grid.setDetailExpanded('t3', true)).to.equal(true);
        expect(await shown(grid)).to.deep.equal([['trip 3', content(kind, 3)]]);
        return grid;
      };

      it('through a move by a real drag and by the keyboard', async () => {
        const grid = await make();
        const log = toggles(grid);
        // Down: trip 3 lands in front of trip 6.
        await dragRow(grid, 3, 6, by);
        expect(names(grid).slice(2, 7)).to.deep.equal([
          'trip 2',
          'trip 4',
          'trip 5',
          'trip 3',
          'trip 6',
        ]);
        expect(await shown(grid)).to.deep.equal([['trip 3', content(kind, 3)]]);
        expect(grid.isDetailExpanded('t3')).to.equal(true);
        expect(open(grid)).to.deep.equal(['t3']);
        // Another row across the open detail: it stays with its row.
        await dragRow(grid, 6, 2, by);
        expect(names(grid).slice(1, 7)).to.deep.equal([
          'trip 1',
          'trip 6',
          'trip 2',
          'trip 4',
          'trip 5',
          'trip 3',
        ]);
        expect(await shown(grid)).to.deep.equal([['trip 3', content(kind, 3)]]);
        // Up by the keyboard, twice.
        grid.focusCell(6, 'name');
        press(grid, 'ArrowUp', { altKey: true });
        await grid.whenIdle();
        press(grid, 'ArrowUp', { altKey: true });
        expect(await shown(grid)).to.deep.equal([['trip 3', content(kind, 3)]]);
        expect(names(grid).slice(3, 7)).to.deep.equal(['trip 2', 'trip 3', 'trip 4', 'trip 5']);
        expect(grid.getDetailElement('t3')).to.not.equal(null);
        // Nothing was opened or closed on the way.
        expect(log).to.deep.equal([]);
      });

      it('through a move the application makes in its own data', async () => {
        const grid = await make({ editMode: 'request' });
        grid.addEventListener('ae-grid-row-move', (event) => {
          const { fromIndex, toIndex } = (event as CustomEvent).detail;
          const rows = [...(grid.data as Trip[])];
          rows.splice(toIndex, 0, ...rows.splice(fromIndex, 1));
          grid.data = rows;
        });
        await dragRow(grid, 3, 6, by);
        expect(names(grid).slice(3, 7)).to.deep.equal(['trip 4', 'trip 5', 'trip 3', 'trip 6']);
        expect(await shown(grid)).to.deep.equal([['trip 3', content(kind, 3)]]);
        grid.focusCell(5, 'name');
        press(grid, 'ArrowUp', { altKey: true });
        expect(await shown(grid)).to.deep.equal([['trip 3', content(kind, 3)]]);
        expect(names(grid).slice(3, 6)).to.deep.equal(['trip 4', 'trip 3', 'trip 5']);
      });

      it('through a sort, a filter and back', async () => {
        const grid = await make();
        const log = toggles(grid);
        grid.setDetailExpanded('t7', true);
        grid.sort = [{ column: 'km', direction: 'desc' }];
        expect(await shown(grid)).to.deep.equal([
          ['trip 7', content(kind, 7)],
          ['trip 3', content(kind, 3)],
        ]);
        grid.sort = [];
        grid.filters = { km: { kind: 'number', op: 'gt', value: 40 } };
        // Filtered out is not gone: the detail waits for its row.
        expect(await shown(grid)).to.deep.equal([['trip 7', content(kind, 7)]]);
        expect(grid.isDetailExpanded('t3')).to.equal(true);
        grid.filters = {};
        expect(await shown(grid)).to.deep.equal([
          ['trip 3', content(kind, 3)],
          ['trip 7', content(kind, 7)],
        ]);
        expect(log.map((entry) => [entry.rowId, entry.expanded])).to.deep.equal([['t7', true]]);
      });

      it('through new data: under its row, showing what the row holds now', async () => {
        const grid = await make();
        const log = toggles(grid);
        // New row objects, in another order, with other content.
        const next = trips(9, ' new');
        next.splice(6, 0, ...next.splice(3, 1));
        next.reverse();
        grid.data = next;
        expect(await shown(grid)).to.deep.equal([['trip 3 new', content(kind, 3, ' new')]]);
        expect(names(grid)[2]).to.equal('trip 3 new');
        // The same order, new objects: the detail is in the same place and is not left as it was.
        grid.data = next.map((row) => ({
          ...row,
          name: `${row.name}er`,
          km: row.km + 1,
          legs: [],
        }));
        expect(await shown(grid)).to.deep.equal([
          ['trip 3 newer', kind === 'fields' ? 'name=trip 3 newer; km=31' : ''],
        ]);
        // The same row objects, assigned again in another order: it follows.
        const same = [...(grid.data as Trip[])].reverse();
        grid.data = same;
        expect(names(grid)[6]).to.equal('trip 3 newer');
        expect(await shown(grid)).to.deep.equal([
          ['trip 3 newer', kind === 'fields' ? 'name=trip 3 newer; km=31' : ''],
        ]);
        expect(log).to.deep.equal([]);
        expect(open(grid)).to.deep.equal(['t3']);
      });

      it('and close when the row has left the data', async () => {
        const grid = await make();
        grid.setDetailExpanded('t5', true);
        await grid.whenIdle();
        const log = toggles(grid);
        const views: string[] = [];
        grid.addEventListener('ae-grid-view-change', (event) =>
          views.push((event as CustomEvent<{ reason: string }>).detail.reason),
        );
        grid.data = trips(9).filter((row) => row.id !== 't3');
        expect(await shown(grid)).to.deep.equal([['trip 5', content(kind, 5)]]);
        expect(grid.isDetailExpanded('t3')).to.equal(false);
        expect(grid.isDetailExpanded('t5')).to.equal(true);
        expect(grid.getDetailElement('t3')).to.equal(null);
        expect(open(grid)).to.deep.equal(['t5']);
        expect(log).to.deep.equal([{ rowId: 't3', rowIndex: -1, expanded: false, source: 'api' }]);
        expect(views).to.deep.equal(['detail']);
        // A row with that id again is a new row: its detail is closed until it is opened.
        grid.data = trips(9);
        expect(await shown(grid)).to.deep.equal([['trip 5', content(kind, 5)]]);
        expect(grid.isDetailExpanded('t3')).to.equal(false);
        // No rows at all: every detail closes.
        grid.data = [];
        await grid.whenIdle();
        expect(open(grid)).to.equal(undefined);
        expect(log.map((entry) => [entry.rowId, entry.expanded])).to.deep.equal([
          ['t3', false],
          ['t5', false],
        ]);
        grid.data = trips(9);
        expect(await shown(grid)).to.deep.equal([]);
      });

      it('wait for a row that has not been there yet: a view applied before the data', async () => {
        const grid = await mount({ columns, rowId: 'id', detail }, SIZE);
        const log = toggles(grid);
        grid.view = { detailExpanded: ['t2', 't400'] };
        await grid.whenIdle();
        grid.data = [];
        await grid.whenIdle();
        expect(grid.isDetailExpanded('t2')).to.equal(true);
        grid.data = trips(9);
        expect(await shown(grid)).to.deep.equal([['trip 2', content(kind, 2)]]);
        // The row that never came is still wanted, and nothing was reported closed.
        expect(open(grid)).to.deep.equal(['t2', 't400']);
        expect(log).to.deep.equal([]);
      });

      it('go to another grid with a row that is dragged there, and close in the grid it left', async () => {
        const a = await make();
        a.style.height = '280px';
        const b = await mount(
          {
            columns,
            data: trips(2, ' b').map((row) => ({ ...row, id: `b${row.id}` })),
            rowId: 'id',
          },
          { width: 520, height: 150 },
        );
        b.rowDrop = true;
        b.editMode = 'apply';
        await a.whenIdle();
        await b.whenIdle();
        const log = toggles(a);
        const start = handle(a, 3).getBoundingClientRect();
        const target = (b.getCellElement(1, 'name') as HTMLElement).getBoundingClientRect();
        await dragTo(a, 3, [Math.round(start.left + 40), Math.round(target.top + 5)], by, 12);
        await a.whenIdle();
        await b.whenIdle();
        expect((b.data as Trip[]).map((row) => row.id)).to.deep.equal(['bt0', 't3', 'bt1']);
        expect((a.data as Trip[]).map((row) => row.id)).to.not.include('t3');
        expect(await shown(a)).to.deep.equal([]);
        expect(a.isDetailExpanded('t3')).to.equal(false);
        expect(log).to.deep.equal([{ rowId: 't3', rowIndex: -1, expanded: false, source: 'api' }]);
      });
    });

    describe(`ae-grid details (${kind}) where a row's id is its index (${how})`, () => {
      const make = async (props: Record<string, unknown> = {}) => {
        const grid = await mount(
          { columns, data: trips(9), rowDrag: true, editMode: 'apply', detail, ...props },
          SIZE,
        );
        expect(grid.setDetailExpanded(3, true)).to.equal(true);
        expect(await shown(grid)).to.deep.equal([['trip 3', content(kind, 3)]]);
        return grid;
      };

      it('go with their rows when the grid moves a row', async () => {
        const grid = await make();
        grid.setDetailExpanded(7, true);
        await grid.whenIdle();
        const log = toggles(grid);
        // The row with the open detail, down by a real drag: its id is its new index.
        await dragRow(grid, 3, 6, by);
        expect(names(grid).slice(3, 6)).to.deep.equal(['trip 4', 'trip 5', 'trip 3']);
        expect(await shown(grid)).to.deep.equal([
          ['trip 3', content(kind, 3)],
          ['trip 7', content(kind, 7)],
        ]);
        expect(open(grid)).to.deep.equal([5, 7]);
        expect(grid.isDetailExpanded(5)).to.equal(true);
        expect(grid.isDetailExpanded(3)).to.equal(false);
        // A row from under both details to above them: both ids go up by one.
        grid.focusCell(8, 'name');
        for (let i = 0; i < 8; i++) {
          press(grid, 'ArrowUp', { altKey: true });
          await grid.whenIdle();
        }
        expect(names(grid).slice(0, 2)).to.deep.equal(['trip 8', 'trip 0']);
        expect(await shown(grid)).to.deep.equal([
          ['trip 3', content(kind, 3)],
          ['trip 7', content(kind, 7)],
        ]);
        expect(open(grid)).to.deep.equal([6, 8]);
        // A row between them, moved across the lower one.
        grid.focusCell(7, 'name');
        press(grid, 'ArrowDown', { altKey: true });
        expect(await shown(grid)).to.deep.equal([
          ['trip 3', content(kind, 3)],
          ['trip 7', content(kind, 7)],
        ]);
        expect(open(grid)).to.deep.equal([6, 7]);
        expect(log).to.deep.equal([]);
      });

      it('go with their rows when rows leave for another grid or arrive from one, and close with a row that left', async () => {
        const a = await make();
        a.style.height = '300px';
        a.setDetailExpanded(5, true);
        const b = await mount(
          {
            columns,
            data: trips(3, ' b'),
            rowDrag: true,
            rowDrop: true,
            editMode: 'apply',
            detail,
          },
          { width: 520, height: 260 },
        );
        a.rowDrop = true;
        b.setDetailExpanded(1, true);
        await a.whenIdle();
        await b.whenIdle();
        expect(await shown(a)).to.deep.equal([
          ['trip 3', content(kind, 3)],
          ['trip 5', content(kind, 5)],
        ]);
        const logA = toggles(a);
        const logB = toggles(b);
        const into = (
          grid: AeGrid,
          row: number,
          from: AeGrid,
          fromRow: number,
        ): [number, number] => {
          const start = handle(from, fromRow).getBoundingClientRect();
          const target = (grid.getCellElement(row, 'name') as HTMLElement).getBoundingClientRect();
          return [Math.round(start.left + 40), Math.round(target.top + 5)];
        };
        // A row from above both details leaves: they keep their rows, under ids one lower. In
        // the other grid it arrives in front of the row with the detail, whose id goes up.
        await dragTo(a, 1, into(b, 1, a, 1), by, 12);
        await a.whenIdle();
        await b.whenIdle();
        expect(names(b)).to.deep.equal(['trip 0 b', 'trip 1', 'trip 1 b', 'trip 2 b']);
        expect(await shown(b)).to.deep.equal([['trip 1 b', content(kind, 1, ' b')]]);
        expect(open(b)).to.deep.equal([2]);
        expect(names(a).slice(0, 5)).to.deep.equal([
          'trip 0',
          'trip 2',
          'trip 3',
          'trip 4',
          'trip 5',
        ]);
        expect(await shown(a)).to.deep.equal([
          ['trip 3', content(kind, 3)],
          ['trip 5', content(kind, 5)],
        ]);
        expect(open(a)).to.deep.equal([2, 4]);
        expect(logA).to.deep.equal([]);
        expect(logB).to.deep.equal([]);
        // The row with an open detail leaves: its detail closes, the other one keeps its row.
        await dragTo(a, 2, into(b, 0, a, 2), by, 12);
        await a.whenIdle();
        await b.whenIdle();
        expect(names(b)[0]).to.equal('trip 3');
        expect(names(a).slice(0, 4)).to.deep.equal(['trip 0', 'trip 2', 'trip 4', 'trip 5']);
        expect(await shown(a)).to.deep.equal([['trip 5', content(kind, 5)]]);
        expect(open(a)).to.deep.equal([3]);
        expect(logA).to.deep.equal([{ rowId: 2, rowIndex: -1, expanded: false, source: 'api' }]);
        // It arrived as a row without a detail; the detail of the other grid went down by one.
        expect(await shown(b)).to.deep.equal([['trip 1 b', content(kind, 1, ' b')]]);
        expect(open(b)).to.deep.equal([3]);
        expect(logB).to.deep.equal([]);
      });

      it('show the row that is at the index after new data, and close past the end', async () => {
        const grid = await make();
        const log = toggles(grid);
        // Another row is the fourth now: the detail there is that row's.
        const next = trips(9, ' new');
        next.splice(6, 0, ...next.splice(3, 1));
        grid.data = next;
        expect(await shown(grid)).to.deep.equal([['trip 4 new', content(kind, 4, ' new')]]);
        expect(log).to.deep.equal([]);
        // Three rows: there is no fourth.
        grid.data = trips(3);
        expect(await shown(grid)).to.deep.equal([]);
        expect(grid.isDetailExpanded(3)).to.equal(false);
        expect(log).to.deep.equal([{ rowId: 3, rowIndex: -1, expanded: false, source: 'api' }]);
      });
    });
  }

  describe(`ae-grid details a server delivers follow their rows (${how})`, () => {
    const served = (id: string | number): Row[] => [
      { no: 1, place: `served ${String(id)}a` },
      { no: 2, place: `served ${String(id)}b` },
    ];
    const REMOTE: Array<['fields' | 'grid', Record<string, unknown>]> = [
      ['grid', { remote: true, columns: [{ id: 'no' }, { id: 'place' }], rowId: 'no' }],
      ['fields', { remote: true, template: 'keyValue', fields: ['place'] }],
    ];
    const what = (kind: 'fields' | 'grid', id: string | number) =>
      kind === 'grid' ? `served ${id}a, served ${id}b` : `place=served ${id}a`;
    const asked = (server: FakeServer) =>
      server.requests
        .filter((request) => request.detailOf !== undefined)
        .map((request) => request.detailOf);

    for (const [kind, detail] of REMOTE) {
      it(`${kind}: through a move, a sort and new data, and close when the row is gone`, async () => {
        const table = trips(9) as unknown as Row[];
        const grid = await mount(
          { columns, data: table, rowId: 'id', rowDrag: true, editMode: 'apply', detail },
          SIZE,
        );
        const server = new FakeServer(grid, table, { detail: served });
        grid.setDetailExpanded('t3', true);
        await settle(grid, server);
        expect(await shown(grid)).to.deep.equal([['trip 3', what(kind, 't3')]]);
        const log = toggles(grid);
        await dragRow(grid, 3, 6, by);
        await settle(grid, server);
        expect(names(grid).slice(3, 6)).to.deep.equal(['trip 4', 'trip 5', 'trip 3']);
        expect(await shown(grid)).to.deep.equal([['trip 3', what(kind, 't3')]]);
        grid.sort = [{ column: 'km', direction: 'desc' }];
        await settle(grid, server);
        expect(await shown(grid)).to.deep.equal([['trip 3', what(kind, 't3')]]);
        grid.sort = [];
        const next = trips(9, ' new').reverse();
        grid.data = next;
        await settle(grid, server);
        expect(await shown(grid)).to.deep.equal([['trip 3 new', what(kind, 't3')]]);
        // What the server sent is kept by row id: it was asked once.
        expect(asked(server)).to.deep.equal(['t3']);
        expect(log).to.deep.equal([]);
        grid.data = next.filter((row) => row.id !== 't3');
        await settle(grid, server);
        expect(await shown(grid)).to.deep.equal([]);
        expect(grid.isDetailExpanded('t3')).to.equal(false);
        expect(log).to.deep.equal([{ rowId: 't3', rowIndex: -1, expanded: false, source: 'api' }]);
      });

      it(`${kind}: where a row's id is its index, the detail of the moved row is asked for under its new id`, async () => {
        const table = trips(9) as unknown as Row[];
        const grid = await mount(
          { columns, data: table, rowDrag: true, editMode: 'apply', detail },
          SIZE,
        );
        const server = new FakeServer(grid, table, { detail: served });
        grid.setDetailExpanded(3, true);
        await settle(grid, server);
        expect(await shown(grid)).to.deep.equal([['trip 3', what(kind, 3)]]);
        grid.focusCell(3, 'name');
        press(grid, 'ArrowDown', { altKey: true });
        await settle(grid, server);
        expect(names(grid).slice(3, 5)).to.deep.equal(['trip 4', 'trip 3']);
        // The detail is under its row, and it is what the server holds for the row's id now.
        expect(await shown(grid)).to.deep.equal([['trip 3', what(kind, 4)]]);
        expect(asked(server)).to.deep.equal([3, 4]);
        expect(grid.isDetailExpanded(4)).to.equal(true);
        expect(grid.isDetailExpanded(3)).to.equal(false);
      });
    }
  });
}
