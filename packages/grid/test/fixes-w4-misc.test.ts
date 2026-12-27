/**
 * Fixes of the fourth round: faults seen while the grid ran on 1,000,000 real rows. Each case is
 * the mechanism at a small size; the numbers at a million rows are measured by hand.
 */
import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridFindEventDetail,
  AeGridExportEventDetail,
  AeGridExportStartEventDetail,
  AeGridFilterValuesRequestEventDetail,
  AeGridStatusEventDetail,
  AeGridRowsCancelEventDetail,
  AeGridRowsRequestEventDetail,
} from '../src/index';
import { accessibleNode, scan } from './accessibility';
import { mount, press, root, row, rows } from './helpers';
import { keyPress, mouseClick as mouse } from './input';
import {
  saleColumns,
  sales,
  serverGrid,
  settle,
  treeColumns,
  treeTable,
  wait,
} from './server-fake';

/** The keys of a value, sorted, with the keys of what it holds: `{a, b: [{c}]}`. */
function keysOf(value: unknown): string {
  if (Array.isArray(value)) {
    const inner = [...new Set(value.map(keysOf))].filter((text) => text !== '');
    return `[${inner.join('|')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const parts = Object.keys(record)
      .sort()
      .map((key) => {
        const inner = keysOf(record[key]);
        return inner === '' ? key : `${key}: ${inner}`;
      });
    return `{${parts.join(', ')}}`;
  }
  return '';
}

const last = <T>(list: readonly T[]): T => list[list.length - 1];

describe('ae-grid fourth-round fixes', () => {
  describe('what a server request carries', () => {
    it('a flat request has six keys, and the filters that are set', async () => {
      const { grid, server } = await serverGrid(sales(600), { rowCount: 600 });
      expect(keysOf(server.requests[0])).to.equal(
        '{endRow, filters: {}, quickFilter, requestId, sort: [], startRow}',
      );
      expect(server.requests[0].endRow).to.equal(100);
      grid.sort = [{ column: 'qty', direction: 'desc' }];
      grid.filters = { region: { kind: 'text', op: 'contains', value: 'o' } };
      grid.quickFilter = 'a';
      grid.advancedFilter = { column: 'qty', kind: 'number', op: 'gt', value: 2 } as never;
      grid.rowFilter = { mode: 'exclude', ids: ['s1'] };
      await settle(grid, server);
      const request = last(server.requests);
      expect(keysOf(request)).to.equal(
        '{advancedFilter: {conditions: [{column, kind, op, value}], op}, endRow, ' +
          'filters: {region: {kind, op, value}}, quickFilter, requestId, ' +
          'rowFilter: {count, mode}, sort: [{column, direction, nulls}], startRow}',
      );
      expect(request.sort).to.deep.equal([{ column: 'qty', direction: 'desc', nulls: 'last' }]);
      expect(request.rowFilter).to.deep.equal({ mode: 'exclude', count: 1 });
    });

    it('a group level is sent as it is set: orderBy, orderColumn, direction, limit, limitScope', async () => {
      const levels = [
        {
          column: 'region',
          orderBy: 'aggregate' as const,
          orderColumn: 'qty',
          direction: 'desc' as const,
          limit: 3,
          limitScope: 'level' as const,
        },
        { column: 'country' },
      ];
      const { grid, server } = await serverGrid(
        sales(600),
        { group: true },
        { group: levels, grandTotal: true },
      );
      const top = server.requests[0];
      expect(keysOf(top)).to.equal(
        '{aggregates: [{aggregate, column}], endRow, filters: {}, grandTotal, ' +
          'group: [{column, direction, limit, limitScope, orderBy, orderColumn}|{column}], ' +
          'groupKeys: [], quickFilter, requestId, sort: [], startRow}',
      );
      expect(top.group).to.deep.equal(levels);
      expect(top.grandTotal).to.equal(true);
      expect(top.aggregates).to.deep.equal([
        { column: 'qty', aggregate: 'sum' },
        { column: 'price', aggregate: 'max' },
      ]);
      // A level inside a group: the same keys without `grandTotal`, and `endRow` stops at the
      // number of children the server gave for the group.
      const first = grid.getRow(0);
      const key = first && first.kind === 'group' ? first.group.key : null;
      const children = first && first.kind === 'group' ? first.group.childCount : -1;
      grid.setGroupExpanded([key], true);
      await settle(grid, server);
      const inner = last(server.requests);
      expect(Object.keys(inner).sort().join(', ')).to.equal(
        'aggregates, endRow, filters, group, groupKeys, quickFilter, requestId, sort, startRow',
      );
      expect(inner.groupKeys).to.deep.equal([key]);
      expect(inner.endRow).to.equal(children);
      expect(inner.group).to.deep.equal(levels);
    });

    it('a tree level has parentId and parentIds; a page adds page and pageSize on every level', async () => {
      const { grid, server } = await serverGrid(
        treeTable(5, 3, 3),
        { tree: true },
        { columns: treeColumns },
      );
      expect(Object.keys(server.requests[0]).sort().join(', ')).to.equal(
        'endRow, filters, parentId, parentIds, quickFilter, requestId, sort, startRow',
      );
      expect(server.requests[0].parentId).to.equal(null);
      expect(server.requests[0].parentIds).to.deep.equal([]);
      grid.pagination = { pageSize: 2 };
      await settle(grid, server);
      grid.setRowExpanded(0, true);
      await settle(grid, server);
      const child = last(server.requests);
      expect(Object.keys(child).sort().join(', ')).to.equal(
        'endRow, filters, page, pageSize, parentId, parentIds, quickFilter, requestId, sort, startRow',
      );
      expect(child.parentId).to.equal('n0');
      expect(child.parentIds).to.deep.equal(['n0']);
      expect(child.page).to.equal(1);
      expect(child.pageSize).to.equal(2);
    });

    it('a pivot level has pivot, groupKeys and pivotSort', async () => {
      const pivot = {
        rows: [{ column: 'region' }, { column: 'country' }],
        columns: [{ column: 'year' }],
        values: [{ column: 'qty', aggregate: 'sum' as const }],
        rowTotals: true,
        grandTotal: true,
      };
      const { grid, server } = await serverGrid(sales(600), { pivot: true }, { pivot });
      expect(Object.keys(server.requests[0]).sort().join(', ')).to.equal(
        'endRow, filters, groupKeys, pivot, pivotSort, quickFilter, requestId, sort, startRow',
      );
      expect(server.requests[0].pivot).to.deep.equal(pivot);
      const columns = grid.getPivotColumns();
      const value = columns.find((entry) => entry.kind === 'value');
      const total = columns.find((entry) => entry.kind === 'total');
      grid.sort = [
        { column: value ? value.id : '', direction: 'desc' },
        { column: 'pivot:rows', direction: 'asc' },
        { column: total ? total.id : '', direction: 'asc', nulls: 'first' },
      ];
      await settle(grid, server);
      expect(last(server.requests).pivotSort).to.deep.equal([
        {
          by: 'value',
          keys: value ? value.keys : null,
          column: 'qty',
          aggregate: 'sum',
          direction: 'desc',
          nulls: 'last',
        },
        { by: 'rows', direction: 'asc', nulls: 'last' },
        { by: 'total', column: 'qty', aggregate: 'sum', direction: 'asc', nulls: 'first' },
      ]);
    });

    it('a detail request names the row and carries no sort or filter of the grid', async () => {
      const { grid, server } = await serverGrid(
        sales(600),
        { rowCount: 600 },
        {
          detail: { template: 'keyValue', fields: ['region'], remote: true },
          sort: [{ column: 'qty', direction: 'desc' }],
          quickFilter: 'a',
        },
        { detail: () => [{ region: 'x' }] },
      );
      const id = grid.getRow(0)?.rowId ?? '';
      grid.setDetailExpanded(id, true);
      await settle(grid, server);
      const asked = server.requests.filter((request) => request.detailOf !== undefined);
      expect(asked.length).to.equal(1);
      expect(asked[0]).to.deep.equal({
        requestId: asked[0].requestId,
        startRow: 0,
        endRow: 10000,
        sort: [],
        filters: {},
        quickFilter: '',
        detailOf: id,
      });
    });

    it('a values request and a cancel have their own keys', async () => {
      const { grid, server } = await serverGrid(
        sales(600),
        { rowCount: 600 },
        { quickFilter: 'a' },
        { holds: (request) => request.sort.length > 0 },
      );
      const asked: AeGridFilterValuesRequestEventDetail[] = [];
      grid.addEventListener('ae-grid-filter-values-request', (event) => {
        asked.push((event as CustomEvent<AeGridFilterValuesRequestEventDetail>).detail);
      });
      grid.openColumnFilter('region');
      const mode = root(grid).querySelector('[part="filter-panel"] select') as HTMLSelectElement;
      mode.value = 'values';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(40);
      expect(asked.length).to.equal(1);
      expect(Object.keys(asked[0]).sort().join(', ')).to.equal(
        'columnId, field, filters, limit, quickFilter, requestId',
      );
      grid.closePopups();
      // A request that is waiting when the view changes is cancelled by id, with the reason.
      const cancels: AeGridRowsCancelEventDetail[] = [];
      grid.addEventListener('ae-grid-rows-cancel', (event) => {
        cancels.push((event as CustomEvent<AeGridRowsCancelEventDetail>).detail);
      });
      grid.sort = [{ column: 'qty', direction: 'asc' }];
      await wait(40);
      const held = server.held.map((request) => request.requestId);
      expect(held.length).to.equal(1);
      grid.sort = [];
      await settle(grid, server);
      expect(cancels).to.deep.equal([{ requestIds: held, reason: 'view' }]);
    });

    it('the README names every key that is sent, and no other key for a group level', async () => {
      const text = await (await fetch(new URL('../README.md', import.meta.url))).text();
      const from = text.indexOf('\n## Server-side rows');
      const section = text.slice(from, text.indexOf('\n## Master/detail', from));
      expect(section.length).to.be.greaterThan(5000);
      const seen: AeGridRowsRequestEventDetail[] = [];
      const collect = (server: { requests: AeGridRowsRequestEventDetail[] }) => {
        seen.push(...server.requests);
      };
      collect(
        (await serverGrid(sales(60), { rowCount: 60 }, { pagination: { pageSize: 20 } })).server,
      );
      collect(
        (
          await serverGrid(
            sales(60),
            { group: true },
            { group: [{ column: 'region', orderBy: 'count' }], grandTotal: true },
          )
        ).server,
      );
      collect(
        (await serverGrid(treeTable(3, 2, 2), { tree: true }, { columns: treeColumns })).server,
      );
      collect(
        (
          await serverGrid(
            sales(60),
            { pivot: true },
            { pivot: { rows: [{ column: 'region' }], values: [{ column: 'qty' }] } },
          )
        ).server,
      );
      const keys = new Set<string>();
      for (const request of seen) for (const key of Object.keys(request)) keys.add(key);
      expect([...keys].sort().join(', ')).to.equal(
        'aggregates, endRow, filters, grandTotal, group, groupKeys, page, pageSize, parentId, ' +
          'parentIds, pivot, pivotSort, quickFilter, requestId, sort, startRow',
      );
      const missing = [...keys].filter((key) => !new RegExp(`\\b${key}\\b`).test(section));
      expect(missing.join(', ')).to.equal('');
      // The row of the table that describes `group`: the keys of a level are those of `grid.group`.
      const row =
        section.split('\n').find((line) => line.startsWith('| `group` | `remote.group`')) ?? '';
      expect(row).to.contain('orderBy?');
      expect(row).to.contain('limitScope?');
      expect(/\border\?/.test(row)).to.equal(false);
      expect(row.includes('nulls?')).to.equal(false);
      expect(/each level's `order`/.test(section)).to.equal(false);
    });
  });

  describe("row numbers in the grid's locale", () => {
    const numbered = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ id: i, city: i % 2 ? 'Oslo' : 'Bergen' }));
    const columns = [
      { id: 'id', type: 'number' as const, width: 120 },
      { id: 'city', width: 140 },
    ];

    /** The number the last rendered row of the view shows, and whether its cell cuts it. */
    function lastNumber(grid: AeGrid): { text: string; cut: boolean; index: string } {
      const el = last(rows(grid));
      const cell = el.querySelector<HTMLElement>('.rownum-cell, .group-row-number') as HTMLElement;
      const hidden = cell.querySelector('.visually-hidden')?.textContent ?? '';
      return {
        text: (cell.textContent ?? '').slice(hidden.length),
        cut: cell.scrollWidth > cell.clientWidth,
        index: el.getAttribute('aria-rowindex') ?? '',
      };
    }

    it('groups the digits like every other number, and follows a change of locale', async () => {
      const grid = await mount({
        columns,
        data: numbered(1234567),
        rowNumbers: true,
        locale: 'en-US',
      });
      grid.scrollToRow(1234566);
      await grid.whenIdle();
      expect(lastNumber(grid)).to.deep.equal({ text: '1,234,567', cut: false, index: '1234568' });
      grid.locale = 'de-DE';
      await grid.whenIdle();
      expect(lastNumber(grid)).to.deep.equal({ text: '1.234.567', cut: false, index: '1234568' });
      // Digits of the locale's own numbering system, too.
      grid.locale = 'ar-EG';
      await grid.whenIdle();
      expect(lastNumber(grid).text).to.equal(new Intl.NumberFormat('ar-EG').format(1234567));
      expect(lastNumber(grid).cut).to.equal(false);
    });

    it('numbers group rows and the total row the same way', async () => {
      const grid = await mount({
        columns,
        data: numbered(3000),
        rowNumbers: true,
        locale: 'en-US',
        group: [{ column: 'city' }],
        grandTotal: true,
      });
      grid.expandAll();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(3003);
      // The total row is the last row of the view; the group row of the second city is row 1,502.
      expect(lastNumber(grid).text).to.equal('3,003');
      grid.scrollToRow(1501);
      await grid.whenIdle();
      const group = root(grid).querySelector('[role="row"][aria-rowindex="1503"]') as HTMLElement;
      const number = group.querySelector('.group-row-number') as HTMLElement;
      const hidden = number.querySelector('.visually-hidden')?.textContent ?? '';
      expect((number.textContent ?? '').slice(hidden.length)).to.equal('1,502');
      expect(number.scrollWidth > number.clientWidth).to.equal(false);
    });

    it('an export still writes plain numbers', async () => {
      const grid = await mount({
        columns,
        data: numbered(1200),
        rowNumbers: true,
        locale: 'en-US',
      });
      const text = await (await grid.exportCsv({ rowNumbers: true } as never)).text();
      const lines = text.trim().split('\r\n');
      expect(lines.length).to.equal(1201);
      expect(lines[1200]).to.equal('1200,1199,Oslo');
    });
  });

  describe('the field list of a detail', () => {
    const tripColumns = [
      { id: 'trip', type: 'number' as const, width: 80 },
      {
        id: 'fare',
        type: 'number' as const,
        width: 90,
        editable: true,
        format: { kind: 'currency' as const, currency: 'USD' },
      },
      { id: 'tip', type: 'number' as const, width: 90 },
      // A column that reads another field than its id.
      { id: 'where', field: 'zone', header: 'Zone', width: 90 },
      {
        id: 'share',
        header: 'Tip %',
        formula: 'IF([fare] > 0, [tip] / [fare], "")',
        width: 100,
        format: { kind: 'percent' as const, maximumFractionDigits: 1 },
        cell: { kind: 'progress' as const, min: 0, max: 0.4 },
      },
      {
        id: 'net',
        header: 'Net',
        formula: '[fare] - [tip]',
        width: 100,
        format: { kind: 'currency' as const, currency: 'USD' },
        hidden: true,
      },
      { id: 'ratio', header: 'Ratio', formula: '[fare] / [tip]', width: 100 },
    ];
    const fields = ['fare', 'share', 'net', 'ratio', 'where', { field: 'memo', label: 'Memo' }];
    const trips = [
      { trip: 1, fare: 20, tip: 5, zone: 'Midtown', memo: 'first' },
      { trip: 2, fare: 0, tip: 0, zone: 'Harlem', memo: 'second' },
      { trip: 3, fare: 12.5, tip: 2.5, zone: 'SoHo', memo: 'third' },
    ];

    /** Label and value of every line of the open detail of a row. */
    function lines(grid: AeGrid, id: string | number): string[] {
      const region = grid.getDetailElement(id)?.closest('.detail') ?? null;
      const list = region ? region.querySelector('dl') : null;
      if (!list) return ['no detail'];
      const out: string[] = [];
      const labels = list.querySelectorAll('dt');
      const values = list.querySelectorAll('dd');
      for (let i = 0; i < labels.length; i++) {
        out.push(`${labels[i].textContent}: ${values[i].textContent}`);
      }
      return out;
    }

    it('shows calculated columns, hidden ones and columns that read another field', async () => {
      const grid = await mount({
        columns: tripColumns,
        data: trips.map((row) => ({ ...row })),
        rowId: 'trip',
        locale: 'en-US',
        detail: { template: 'keyValue', fields },
      });
      grid.setDetailExpanded(1, true);
      grid.setDetailExpanded(2, true);
      await grid.whenIdle();
      expect(lines(grid, 1)).to.deep.equal([
        'fare: $20.00',
        'Tip %: 25%',
        'Net: $15.00',
        'Ratio: 4',
        'Zone: Midtown',
        'Memo: first',
      ]);
      // Formulas without a result: an empty text, and what the cell of a failed one shows.
      const failed = grid.getCellElement(1, 'ratio')?.textContent ?? 'no cell';
      expect(failed).to.not.equal('');
      expect(lines(grid, 2)).to.deep.equal([
        'fare: $0.00',
        'Tip %: ',
        'Net: $0.00',
        `Ratio: ${failed}`,
        'Zone: Harlem',
        'Memo: second',
      ]);
    });

    it('reads columnar data the same way', async () => {
      const grid = await mount({
        columns: tripColumns,
        data: {
          rowCount: 3,
          columns: {
            trip: Float64Array.from([1, 2, 3]),
            fare: Float64Array.from([20, 0, 12.5]),
            tip: Float64Array.from([5, 0, 2.5]),
            zone: ['Midtown', 'Harlem', 'SoHo'],
            memo: ['first', 'second', 'third'],
          },
        },
        rowId: 'trip',
        locale: 'en-US',
        detail: { template: 'keyValue', fields },
      });
      grid.setDetailExpanded(3, true);
      await grid.whenIdle();
      expect(lines(grid, 3)).to.deep.equal([
        'fare: $12.50',
        'Tip %: 20%',
        'Net: $10.00',
        'Ratio: 5',
        'Zone: SoHo',
        'Memo: third',
      ]);
    });

    it('an open list follows an edit, a new format and a new locale', async () => {
      const grid = await mount({
        columns: tripColumns,
        data: trips.map((row) => ({ ...row })),
        rowId: 'trip',
        locale: 'en-US',
        editMode: 'apply',
        detail: { template: 'keyValue', fields },
      });
      grid.setDetailExpanded(1, true);
      await grid.whenIdle();
      const region = grid.getDetailElement(1);
      grid.applyEdits([{ rowId: 1, columnId: 'fare', value: 50 }]);
      await grid.whenIdle();
      expect(lines(grid, 1).slice(0, 4)).to.deep.equal([
        'fare: $50.00',
        'Tip %: 10%',
        'Net: $45.00',
        'Ratio: 10',
      ]);
      // The same elements: a list that has the focus keeps it.
      expect(grid.getDetailElement(1) === region).to.equal(true);
      grid.locale = 'de-DE';
      await grid.whenIdle();
      expect(lines(grid, 1)[0]).to.equal(
        `fare: ${new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'USD' }).format(50)}`,
      );
    });
  });

  describe('the numbers of a selection by column type', () => {
    const DAY = 86_400_000;
    const T0 = Date.UTC(2019, 0, 1, 8, 30);
    const when = { kind: 'date' as const, dateStyle: 'medium' as const, timeZone: 'UTC' };
    const statColumns = [
      { id: 'n', type: 'number' as const, width: 80 },
      { id: 'pickup', type: 'date' as const, width: 150, format: when },
      { id: 'dropoff', type: 'date' as const, width: 150, format: when },
      { id: 'paid', type: 'boolean' as const, width: 80 },
      { id: 'fare', type: 'number' as const, width: 90 },
      { id: 'zone', width: 90 },
      { id: 'twice', formula: '[fare] * 2', width: 90 },
    ];
    /** Dates stored as epoch numbers in typed arrays, as a large table holds them. */
    const typed = (count: number) => ({
      rowCount: count,
      columns: {
        n: Float64Array.from({ length: count }, (_, i) => i + 1),
        pickup: Float64Array.from({ length: count }, (_, i) => T0 + i * DAY),
        dropoff: Float64Array.from({ length: count }, (_, i) => T0 + i * DAY + 3_600_000),
        paid: Uint8Array.from({ length: count }, (_, i) => i % 2),
        fare: Float64Array.from({ length: count }, (_, i) => 10 + i),
        zone: Array.from({ length: count }, (_, i) => `Z${i}`),
      },
    });
    const bar = (grid: AeGrid) => root(grid).querySelector('[part="status-range"]') as HTMLElement;
    const shown = (grid: AeGrid): string[] =>
      [...bar(grid).querySelectorAll('[data-item]')].map(
        (el) => `${el.getAttribute('data-item')}=${el.querySelector('.status-value')?.textContent}`,
      );
    const spoken = () => document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '';
    const day = (epoch: number) =>
      new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(epoch);

    /** Select a range and wait for the numbers the bar reports for it. */
    async function select(
      grid: AeGrid,
      range: { startRow: number; endRow: number; startColumn: string; endColumn: string },
    ): Promise<AeGridStatusEventDetail['range']> {
      let reported: AeGridStatusEventDetail | null = null;
      const listen = (event: Event) => {
        reported = (event as CustomEvent<AeGridStatusEventDetail>).detail;
      };
      grid.addEventListener('ae-grid-status-change', listen);
      grid.ranges = [range];
      for (let i = 0; i < 300; i++) {
        await wait(10);
        const now = reported as AeGridStatusEventDetail | null;
        if (now && now.range) break;
      }
      grid.removeEventListener('ae-grid-status-change', listen);
      const now = reported as AeGridStatusEventDetail | null;
      return now ? now.range : null;
    }

    it('dates are counted and have an earliest and a latest, never a sum', async () => {
      const grid = await mount({
        columns: statColumns,
        data: typed(50),
        statusBar: true,
        locale: 'en-US',
      });
      const range = await select(grid, {
        startRow: 2,
        endRow: 6,
        startColumn: 'pickup',
        endColumn: 'dropoff',
      });
      expect(range).to.deep.equal({
        cellCount: 10,
        count: 0,
        sum: null,
        avg: null,
        min: null,
        max: null,
        truncated: false,
        dates: { count: 10, earliest: T0 + 2 * DAY, latest: T0 + 6 * DAY + 3_600_000 },
      });
      expect(shown(grid)).to.deep.equal([
        'dates=10',
        `earliest=${day(T0 + 2 * DAY)}`,
        `latest=${day(T0 + 6 * DAY)}`,
      ]);
      // It is said, too: a selection of dates used to be passed over in silence.
      const said = `Selected dates: count 10, earliest ${day(T0 + 2 * DAY)}, latest ${day(T0 + 6 * DAY)}.`;
      for (let i = 0; i < 200 && spoken() !== said; i++) await wait(10);
      expect(spoken()).to.equal(said);
    });

    it('a mixed range keeps numbers and dates apart and sums no yes/no cells', async () => {
      const grid = await mount({
        columns: statColumns,
        data: typed(50),
        statusBar: true,
        locale: 'en-US',
      });
      // Rows 0 to 3 of every column: n 1..4, fare 10..13, twice 20..26, two date columns, a
      // yes/no column stored as 0 and 1, and text.
      const range = await select(grid, {
        startRow: 0,
        endRow: 3,
        startColumn: 'n',
        endColumn: 'twice',
      });
      expect(range).to.deep.equal({
        cellCount: 28,
        count: 12,
        sum: 10 + 46 + 92,
        avg: 148 / 12,
        min: 1,
        max: 26,
        truncated: false,
        dates: { count: 8, earliest: T0, latest: T0 + 3 * DAY + 3_600_000 },
      });
      expect(shown(grid)).to.deep.equal([
        'count=12',
        'sum=148',
        'avg=12.3333',
        'min=1',
        'max=26',
        'dates=8',
        `earliest=${day(T0)}`,
        `latest=${day(T0 + 3 * DAY)}`,
      ]);
      const said =
        'Selected numbers: count 12, sum 148, average 12.3333, minimum 1, maximum 26. ' +
        `Selected dates: count 8, earliest ${day(T0)}, latest ${day(T0 + 3 * DAY)}.`;
      for (let i = 0; i < 200 && spoken() !== said; i++) await wait(10);
      expect(spoken()).to.equal(said);
    });

    it('reads dates however they are stored, and skips what is not a date', async () => {
      const grid = await mount({
        columns: statColumns,
        data: [
          { n: 1, pickup: new Date(T0 + 5 * DAY), paid: true, fare: 3 },
          { n: 2, pickup: '2019-01-03T08:30:00Z', paid: false, fare: 4 },
          { n: 3, pickup: T0 + 9 * DAY, paid: true, fare: 5 },
          { n: 4, pickup: 'not a date', paid: true, fare: 6 },
          { n: 5, pickup: null, paid: false, fare: 7 },
          { n: 6, pickup: new Date(Number.NaN), paid: false, fare: 8 },
        ],
        statusBar: true,
        locale: 'en-US',
      });
      const range = await select(grid, {
        startRow: 0,
        endRow: 5,
        startColumn: 'pickup',
        endColumn: 'paid',
      });
      expect(range).to.deep.equal({
        cellCount: 18,
        count: 0,
        sum: null,
        avg: null,
        min: null,
        max: null,
        truncated: false,
        dates: { count: 3, earliest: T0 + 2 * DAY, latest: T0 + 9 * DAY },
      });
      // No dates and no numbers: the count alone, as before.
      const none = await select(grid, {
        startRow: 0,
        endRow: 5,
        startColumn: 'paid',
        endColumn: 'paid',
      });
      expect(none).to.deep.equal({
        cellCount: 6,
        count: 0,
        sum: null,
        avg: null,
        min: null,
        max: null,
        truncated: false,
      });
      expect(shown(grid)).to.deep.equal(['count=0']);
    });
  });

  describe('the row counts of the status bar in every row mode', () => {
    const table = sales(5000);
    const north = table.filter((row) => row.region === 'North').length;
    /** The counts as the bar shows them, with what the properties and the event say. */
    function counts(grid: AeGrid): string {
      const items = [...root(grid).querySelectorAll('[part="status-counts"] [data-item]')];
      return items.map((el) => el.textContent).join(' | ');
    }
    const firstKey = (grid: AeGrid) => {
      const first = grid.getRow(0);
      return first && first.kind === 'group' ? first.group.key : null;
    };

    it('groups from a server: data rows, no Filtered without a filter', async () => {
      const { grid, server } = await serverGrid(
        table,
        { group: true },
        { group: [{ column: 'region' }], statusBar: true, locale: 'en-US' },
      );
      // Four groups are on display; the rows are the 5,000 the groups say they hold.
      expect(grid.rowCount).to.equal(4);
      expect(counts(grid)).to.equal('Rows: 5,000 | Loaded: 0');
      const key = firstKey(grid);
      const inside = table.filter((row) => row.region === key).length;
      grid.setGroupExpanded([key], true);
      await settle(grid, server);
      expect(grid.rowCount).to.equal(4 + inside);
      expect(counts(grid)).to.equal('Rows: 5,000 | Loaded: 100');
      expect(grid.totalRowCount).to.equal(5000);
      expect(grid.filteredRowCount).to.equal(5000);
      // A filter: the server's result is the rows that pass, and the bar calls them that.
      grid.filters = { region: { kind: 'text', op: 'equals', value: 'North' } };
      await settle(grid, server);
      expect(counts(grid)).to.equal(`Filtered: ${north.toLocaleString('en-US')} | Loaded: 0`);
      grid.filters = {};
      grid.quickFilter = 'North';
      await settle(grid, server);
      expect(counts(grid)).to.equal(`Filtered: ${north.toLocaleString('en-US')} | Loaded: 0`);
      // Without it the group that was open is open again.
      grid.quickFilter = '';
      await settle(grid, server);
      expect(counts(grid)).to.equal('Rows: 5,000 | Loaded: 100');
    });

    it('groups from a server: the count of the total row, or what is known without counts', async () => {
      const told = await serverGrid(
        table,
        { group: true },
        { group: [{ column: 'region' }], grandTotal: true, statusBar: true, locale: 'en-US' },
        // A server whose groups do not say how many rows they hold; the total does.
        { silentGroups: true },
      );
      expect(counts(told.grid)).to.equal('Rows: 5,000 | Loaded: 0');
      told.grid.remove();
      const silent = await serverGrid(
        table,
        { group: true },
        { group: [{ column: 'region' }], statusBar: true, locale: 'en-US' },
        { silentGroups: true },
      );
      // Nobody has said anything about rows yet.
      expect(counts(silent.grid)).to.equal('Rows: 0 | Loaded: 0');
      const key = firstKey(silent.grid);
      const inside = table.filter((row) => row.region === key).length;
      silent.grid.setGroupExpanded([key], true);
      await settle(silent.grid, silent.server);
      expect(counts(silent.grid)).to.equal(`Rows: ${inside.toLocaleString('en-US')} | Loaded: 100`);
    });

    it('pages, a tree and a pivot from a server', async () => {
      const paged = await serverGrid(
        table,
        { rowCount: 5000 },
        { pagination: { pageSize: 50 }, statusBar: true, locale: 'en-US' },
      );
      // The view holds the 50 rows of the page; the result has 5,000.
      expect(paged.grid.rowCount).to.equal(50);
      expect(counts(paged.grid)).to.equal('Rows: 5,000 | Loaded: 50');
      expect(paged.grid.filteredRowCount).to.equal(5000);
      paged.grid.remove();

      const tree = await serverGrid(
        treeTable(5, 3, 3),
        { tree: true },
        { columns: treeColumns, statusBar: true, locale: 'en-US' },
      );
      expect(counts(tree.grid)).to.equal('Rows: 5 | Loaded: 5');
      tree.grid.setRowExpanded(0, true);
      await settle(tree.grid, tree.server);
      // The rows of the levels that are open: five top rows and three children.
      expect(counts(tree.grid)).to.equal('Rows: 8 | Loaded: 8');
      tree.grid.remove();

      const pivot = await serverGrid(
        table,
        { pivot: true },
        {
          statusBar: true,
          locale: 'en-US',
          pivot: {
            rows: [{ column: 'region' }],
            columns: [{ column: 'year' }],
            values: [{ column: 'qty', aggregate: 'sum' }],
            grandTotal: true,
          },
        },
      );
      // The rows of a pivot are groups: none of them is a loaded row of the data.
      expect(pivot.grid.rowCount).to.equal(5);
      expect(counts(pivot.grid)).to.equal('Rows: 5,000');
    });

    it('the event reports the same numbers', async () => {
      const { grid, server } = await serverGrid(
        table,
        { group: true },
        { group: [{ column: 'region' }], statusBar: true },
      );
      const seen: AeGridStatusEventDetail[] = [];
      grid.addEventListener('ae-grid-status-change', (event) => {
        seen.push((event as CustomEvent<AeGridStatusEventDetail>).detail);
      });
      grid.setGroupExpanded([firstKey(grid)], true);
      await settle(grid, server);
      expect(last(seen)).to.deep.equal({
        rowCount: 5000,
        filteredRowCount: 5000,
        loadedRowCount: 100,
        selectedCount: 0,
        range: null,
      });
    });

    it('local rows: Filtered while a filter or a group limit takes rows out, and only then', async () => {
      const grid = await mount({
        columns: saleColumns,
        data: table,
        rowId: 'id',
        statusBar: true,
        locale: 'en-US',
      });
      expect(counts(grid)).to.equal('Rows: 5,000');
      // Which rows are on display changes nothing: closed groups, a page, a pivot.
      grid.group = [{ column: 'region' }];
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(4);
      expect(counts(grid)).to.equal('Rows: 5,000');
      grid.group = [];
      grid.pagination = { pageSize: 50 };
      await grid.whenIdle();
      expect(counts(grid)).to.equal('Rows: 5,000');
      grid.pagination = null;
      grid.pivot = { rows: [{ column: 'region' }], values: [{ column: 'qty', aggregate: 'sum' }] };
      await grid.whenIdle();
      expect(counts(grid)).to.equal('Rows: 5,000');
      grid.pivot = null;
      grid.filters = { region: { kind: 'text', op: 'equals', value: 'North' } };
      await grid.whenIdle();
      expect(counts(grid)).to.equal(`Rows: 5,000 | Filtered: ${north.toLocaleString('en-US')}`);
      grid.filters = {};
      // A level that keeps its two largest groups takes the rows of the others out.
      grid.group = [{ column: 'region', orderBy: 'count', direction: 'desc', limit: 2 }];
      await grid.whenIdle();
      expect(counts(grid)).to.equal(
        `Rows: 5,000 | Filtered: ${grid.filteredRowCount.toLocaleString('en-US')}`,
      );
      expect(grid.filteredRowCount).to.be.lessThan(5000);
    });
  });

  describe('the pager in a narrow grid', () => {
    const LONG = {
      pagerPageSize: 'Anzahl der Zeilen pro Seite',
      pagerPage: 'Seitennummer',
      pagerOf: 'von insgesamt {pages} Seiten',
      pagerRows: 'Zeilen {first} bis {last} von insgesamt {total}',
    };
    const rowsOf = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ id: i, city: i % 2 ? 'Oslo' : 'Bergen' }));
    const pagerColumns = [
      { id: 'id', type: 'number' as const, width: 120 },
      { id: 'city', width: 140 },
    ];

    async function frames(grid: AeGrid): Promise<void> {
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await grid.whenIdle();
      }
    }

    /**
     * Where the controls of the pager are. `outside`: controls that reach past the pager or past
     * the cell that holds it; `covered`: controls whose centre another element is drawn over.
     */
    function laidOut(grid: AeGrid): { outside: string[]; covered: string[]; gap: number } {
      const shadow = root(grid);
      const pager = shadow.querySelector('[part="pager"]') as HTMLElement;
      const foot = pager.parentElement as HTMLElement;
      const box = pager.getBoundingClientRect();
      const cell = foot.getBoundingClientRect();
      const outside: string[] = [];
      const covered: string[] = [];
      const controls = pager.querySelectorAll<HTMLElement>('select, input, button');
      for (const control of controls) {
        const name = control.getAttribute('data-go') ?? control.getAttribute('part') ?? '';
        const r = control.getBoundingClientRect();
        const inside = (edge: DOMRect) =>
          r.left >= edge.left - 0.5 &&
          r.right <= edge.right + 0.5 &&
          r.top >= edge.top - 0.5 &&
          r.bottom <= edge.bottom + 0.5;
        if (r.width === 0 || !inside(box) || !inside(cell)) outside.push(name);
        const hit = shadow.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || !(hit === control || control.contains(hit))) covered.push(name);
      }
      // The rows end where the pager starts.
      const body = (
        shadow.querySelector('[part="viewport"]') as HTMLElement
      ).getBoundingClientRect();
      return { outside, covered, gap: Math.round(cell.top - body.bottom) };
    }

    for (const dir of ['ltr', 'rtl'] as const) {
      for (const width of [320, 390]) {
        it(`keeps every control inside it and in reach at ${width} px, ${dir}`, async () => {
          const grid = await mount(
            {
              columns: pagerColumns,
              data: rowsOf(1_000_000),
              locale: 'en-US',
              pagination: { pageSize: 50, pageSizes: [50, 100, 1000] },
            },
            { width, height: 420 },
          );
          grid.dir = dir;
          grid.goToPage(20000);
          await frames(grid);
          expect(laidOut(grid)).to.deep.equal({ outside: [], covered: [], gap: 0 });
          // The list of sizes works where it is.
          const size = root(grid).querySelector('[part="pager-size"]') as HTMLSelectElement;
          size.value = '100';
          size.dispatchEvent(new Event('change', { bubbles: true }));
          await frames(grid);
          expect(grid.getPage()?.pageSize).to.equal(100);
          expect(laidOut(grid)).to.deep.equal({ outside: [], covered: [], gap: 0 });
          // The words that are out of sight here still name the two fields.
          expect((await accessibleNode(size)).name).to.equal('Rows per page');
          const page = root(grid).querySelector('[part="pager-page"]') as HTMLElement;
          expect((await accessibleNode(page)).name).to.equal('Page');
        });

        it(`does so with long translations at ${width} px, ${dir}`, async () => {
          const grid = await mount(
            {
              columns: pagerColumns,
              data: rowsOf(1_000_000),
              locale: 'de-DE',
              messages: LONG,
              pagination: { pageSize: 50, pageSizes: [50, 100, 1000] },
            },
            { width, height: 420 },
          );
          grid.dir = dir;
          grid.goToPage(20000);
          await frames(grid);
          expect(laidOut(grid)).to.deep.equal({ outside: [], covered: [], gap: 0 });
        });
      }
    }

    it('is one line of its usual height in a wide grid, and goes back to it', async () => {
      const grid = await mount(
        {
          columns: pagerColumns,
          data: rowsOf(5000),
          locale: 'en-US',
          pagination: { pageSize: 50, pageSizes: [50, 100] },
        },
        // Inside the 800 px of the test page: a point outside it hits nothing.
        { width: 760, height: 420 },
      );
      await frames(grid);
      const foot = () =>
        (root(grid).querySelector('[part="pager"]') as HTMLElement).parentElement as HTMLElement;
      expect(foot().getBoundingClientRect().height).to.equal(40);
      grid.style.width = '320px';
      await frames(grid);
      expect(foot().getBoundingClientRect().height).to.be.greaterThan(60);
      expect(laidOut(grid)).to.deep.equal({ outside: [], covered: [], gap: 0 });
      grid.style.width = '760px';
      await frames(grid);
      expect(foot().getBoundingClientRect().height).to.equal(40);
      expect(laidOut(grid)).to.deep.equal({ outside: [], covered: [], gap: 0 });
    });

    it('a page size that fits the height settles with a pager of two lines', async () => {
      const grid = await mount(
        {
          columns: pagerColumns,
          data: rowsOf(5000),
          locale: 'en-US',
          pagination: { pageSize: 'auto' },
        },
        { width: 320, height: 420 },
      );
      await frames(grid);
      await frames(grid);
      const page = grid.getPage();
      const shadow = root(grid);
      const body = (shadow.querySelector('[part="viewport"]') as HTMLElement).clientHeight;
      const header = (shadow.querySelector('[part="header"]') as HTMLElement).offsetHeight;
      // As many rows as fit between the header and the pager, all of them in view.
      expect(page?.pageSize).to.equal(Math.floor((body - header) / 32));
      expect(laidOut(grid)).to.deep.equal({ outside: [], covered: [], gap: 0 });
      await frames(grid);
      expect(grid.getPage()?.pageSize).to.equal(page?.pageSize);
    });
  });

  describe('the toggle of a tree row', () => {
    const toggles = (grid: AeGrid) => [
      ...root(grid).querySelectorAll<HTMLElement>('[part~="tree-toggle"]'),
    ];
    const toggleOf = (grid: AeGrid, index: number, column = 'name') =>
      grid.getCellElement(index, column)?.querySelector<HTMLElement>('[part~="tree-toggle"]') ??
      null;
    const centre = (el: HTMLElement): [number, number] => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
    const localTree = (dir: 'ltr' | 'rtl' = 'ltr') =>
      mount({
        columns: treeColumns,
        data: treeTable(4, 2, 3),
        rowId: 'id',
        tree: { parentField: 'parent' },
        dir,
      });

    for (const dir of ['ltr', 'rtl'] as const) {
      it(`is an element with a part, in front of the text, that takes the press (${dir})`, async () => {
        const grid = await localTree(dir);
        // Every row that can be opened has one; it is the only one in its cell.
        expect(toggles(grid).length).to.equal(4);
        const toggle = toggleOf(grid, 1) as HTMLElement;
        const cell = grid.getCellElement(1, 'name') as HTMLElement;
        expect(cell.querySelectorAll('[part~="tree-toggle"]').length).to.equal(1);
        // The row says what is open, not the toggle: it is decoration for assistive technology.
        expect(toggle.getAttribute('aria-hidden')).to.equal('true');
        expect((row(grid, 1) as HTMLElement).getAttribute('aria-expanded')).to.equal('false');
        // As tall as its cell and wide enough to press, between the edge and the text.
        const box = toggle.getBoundingClientRect();
        const outer = cell.getBoundingClientRect();
        expect(Math.round(box.height)).to.equal(Math.round(outer.height));
        expect(Math.round(box.width)).to.equal(26);
        const padding = parseFloat(getComputedStyle(cell).paddingInlineStart);
        const textEdge = dir === 'rtl' ? outer.right - padding : outer.left + padding;
        expect(Math.round(dir === 'rtl' ? box.left : box.right)).to.equal(Math.round(textEdge));
        // The element is what a pointer finds there.
        const [x, y] = centre(toggle);
        expect(root(grid).elementFromPoint(x, y) === toggle).to.equal(true);
        await mouse(x, y);
        await grid.whenIdle();
        expect((row(grid, 1) as HTMLElement).getAttribute('aria-expanded')).to.equal('true');
        expect(grid.rowCount).to.equal(6);
        expect(cell.getAttribute('data-tree')).to.equal('open');
        // A press on the text of the cell selects nothing open or closed.
        const inText = dir === 'rtl' ? textEdge - 12 : textEdge + 12;
        await mouse(inText, y);
        await grid.whenIdle();
        expect(grid.rowCount).to.equal(6);
        const again = toggleOf(grid, 1) as HTMLElement;
        await mouse(...centre(again));
        await grid.whenIdle();
        expect(grid.rowCount).to.equal(4);
      });
    }

    it('leaves have none, and none is left behind when rows are recycled or the tree ends', async () => {
      const grid = await localTree();
      grid.expandAll();
      await grid.whenIdle();
      // 4 top rows, 8 children, 16 leaves: the rendered rows that can be opened have a toggle.
      const expected = () => rows(grid).filter((el) => el.hasAttribute('aria-expanded')).length;
      expect(expected()).to.be.greaterThan(3);
      expect(toggles(grid).length).to.equal(expected());
      for (const el of rows(grid)) {
        const cell = el.querySelector<HTMLElement>('[data-column-id="name"]') as HTMLElement;
        const count = cell.querySelectorAll('[part~="tree-toggle"]').length;
        expect(count).to.equal(el.hasAttribute('aria-expanded') ? 1 : 0);
      }
      // Scrolling gives the row elements to other rows.
      grid.scrollToRow(27);
      await grid.whenIdle();
      expect(toggles(grid).length).to.equal(expected());
      grid.scrollToRow(0);
      await grid.whenIdle();
      expect(toggles(grid).length).to.equal(expected());
      // The text of a tree cell is the value alone.
      expect(grid.getCellElement(0, 'name')?.textContent).to.equal('Node n0');
      grid.tree = null;
      await grid.whenIdle();
      expect(toggles(grid).length).to.equal(0);
    });

    it('can be styled from the page', async () => {
      const style = document.createElement('style');
      style.textContent =
        'ae-grid.styled-toggle::part(tree-toggle) { background-color: rgb(1, 2, 3); }';
      document.head.appendChild(style);
      try {
        const grid = await localTree();
        grid.classList.add('styled-toggle');
        const toggle = toggleOf(grid, 0) as HTMLElement;
        expect(getComputedStyle(toggle).backgroundColor).to.equal('rgb(1, 2, 3)');
      } finally {
        style.remove();
      }
    });

    it('a tree and a pivot from a server have the same element', async () => {
      const tree = await serverGrid(treeTable(5, 2, 3), { tree: true }, { columns: treeColumns });
      expect(toggles(tree.grid).length).to.equal(5);
      const toggle = toggleOf(tree.grid, 2) as HTMLElement;
      expect(toggle.getAttribute('aria-hidden')).to.equal('true');
      await mouse(...centre(toggle));
      await settle(tree.grid, tree.server);
      expect((row(tree.grid, 2) as HTMLElement).getAttribute('aria-expanded')).to.equal('true');
      expect(tree.grid.rowCount).to.equal(7);
      // Rows 3 and 4 are its children and can be opened; opened, their children are leaves.
      tree.grid.setRowExpanded(3, true);
      await settle(tree.grid, tree.server);
      expect(toggleOf(tree.grid, 3) === null).to.equal(false);
      expect(toggleOf(tree.grid, 4) === null).to.equal(true);
      await expect(tree.grid).to.be.accessible();
      tree.grid.remove();

      const pivot = await serverGrid(
        sales(600),
        { pivot: true },
        {
          pivot: {
            rows: [{ column: 'region' }, { column: 'country' }],
            values: [{ column: 'qty', aggregate: 'sum' }],
          },
        },
      );
      const first = toggleOf(pivot.grid, 0, 'pivot:rows') as HTMLElement;
      expect(first === null).to.equal(false);
      await mouse(...centre(first));
      await settle(pivot.grid, pivot.server);
      expect((row(pivot.grid, 0) as HTMLElement).getAttribute('aria-expanded')).to.equal('true');
      // The countries of the region cannot be opened.
      expect(toggleOf(pivot.grid, 1, 'pivot:rows') === null).to.equal(true);
    });
  });

  describe('an export of any size', () => {
    type Format = 'csv' | 'xlsx' | 'pdf';
    const FORMATS: Format[] = ['csv', 'xlsx', 'pdf'];
    const MENU = {
      csv: 'CSV (current view)',
      xlsx: 'Excel (current view)',
      pdf: 'PDF (current view)',
    };
    const columns = [
      { id: 'id', header: 'Id', type: 'number' as const, width: 90 },
      { id: 'city', header: 'City', width: 160 },
    ];
    const plain = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ id: i + 1, city: `City ${i % 7}` }));

    /** Rows that take a quarter of a millisecond each to read while `slow.on`: an export that lasts. */
    function slowRows(count: number) {
      const slow = { on: false };
      const data = Array.from({ length: count }, (_, i) => {
        const record = { id: i + 1 } as { id: number; city: string };
        Object.defineProperty(record, 'city', {
          enumerable: true,
          get() {
            if (slow.on) {
              const until = performance.now() + 0.25;
              while (performance.now() < until);
            }
            return `City ${i % 7}`;
          },
        });
        return record;
      });
      return { slow, data };
    }

    /** Stand in for the browser's download: record the files a link would have saved. */
    function downloads(): { saved: string[]; restore(): void } {
      const saved: string[] = [];
      const capture = (event: MouseEvent) => {
        const link = event.target;
        if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download')) return;
        saved.push(link.download);
        event.preventDefault();
      };
      document.addEventListener('click', capture, true);
      return { saved, restore: () => document.removeEventListener('click', capture, true) };
    }

    function exportsOf(grid: AeGrid) {
      const log: string[] = [];
      const starts: AeGridExportStartEventDetail[] = [];
      const done: AeGridExportEventDetail[] = [];
      grid.addEventListener('ae-grid-export-start', (event) => {
        log.push('start');
        starts.push((event as CustomEvent<AeGridExportStartEventDetail>).detail);
      });
      grid.addEventListener('ae-grid-export', (event) => {
        log.push('export');
        done.push((event as CustomEvent<AeGridExportEventDetail>).detail);
      });
      return { log, starts, done };
    }

    const run = (grid: AeGrid, format: Format, options: Record<string, unknown> = {}) =>
      format === 'csv'
        ? grid.exportCsv(options)
        : format === 'xlsx'
          ? grid.exportXlsx(options)
          : grid.exportPdf(options);

    const live = () => document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '';
    const notice = (grid: AeGrid) =>
      root(grid).querySelector<HTMLElement>('[part~="export-progress"]');
    const noticeText = (grid: AeGrid) =>
      root(grid).querySelector('[part~="export-progress-text"]')?.textContent ?? '';
    const cancelButton = (grid: AeGrid) =>
      root(grid).querySelector<HTMLButtonElement>('[part~="export-cancel"]');

    /** Choose an item of the Export submenu, as a person does from a cell. */
    async function fromMenu(grid: AeGrid, format: Format): Promise<void> {
      const target = grid.getCellElement(
        1,
        grid.columns[grid.columns.length - 1].id,
      ) as HTMLElement;
      const box = target.getBoundingClientRect();
      target.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          composed: true,
          cancelable: true,
          button: 2,
          clientX: box.left + 6,
          clientY: box.top + 6,
        }),
      );
      await grid.whenIdle();
      const item = (label: string) =>
        [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
          (el) => el.querySelector('.menu-label')?.textContent === label,
        ) as HTMLElement;
      item('Export').focus();
      // The submenu opens towards the inline end.
      press(grid, grid.getAttribute('dir') === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
      item(MENU[format]).click();
    }

    async function until(check: () => boolean, what: string, ms = 5000): Promise<void> {
      const end = performance.now() + ms;
      while (!check()) {
        if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
        await wait(20);
      }
    }

    it('stops a PDF at 2,000 pages unless more are asked for, and says so beforehand', async () => {
      // A small sheet of paper: a few rows a page, so thousands of pages are a few thousand rows.
      const grid = await mount({ columns: [columns[0]], data: plain(9000), rowId: 'id' });
      const seen = exportsOf(grid);
      const paper = { pageSize: { width: 144, height: 144 } };

      await grid.exportPdf({ ...paper, maxPages: 50_000 });
      const pages = seen.done[0].pageCount as number;
      expect(pages).to.be.greaterThan(2000);
      expect(seen.done[0]).to.include({ rowCount: 9000, truncated: false });
      // Known before a row is written: the page count of the start is the one of the file.
      expect(seen.starts[0]).to.deep.equal({
        format: 'pdf',
        rowCount: 9000,
        columnCount: 1,
        truncated: false,
        pageCount: pages,
        pageCountExact: true,
      });

      await grid.exportPdf(paper);
      expect(seen.starts[1]).to.include({ pageCount: pages, truncated: true });
      expect(seen.done[1]).to.include({ pageCount: 2000, truncated: true });
      const perPage = 9000 / pages;
      expect(seen.done[1].rowCount).to.be.within(2000 * perPage - 10, 2000 * perPage + 10);
      expect(live()).to.match(/^Exported the first [\d,]+ rows to PDF; the rest did not fit$/);

      await grid.exportPdf({ ...paper, maxPages: 3 });
      expect(seen.done[2]).to.include({ pageCount: 3, truncated: true });
      // Not a number of pages: the default, with a warning in the console.
      await grid.exportPdf({ ...paper, maxPages: 'all' as never });
      expect(seen.done[3]).to.include({ pageCount: 2000, truncated: true });
      // More than a file can hold: the most it can.
      await grid.exportPdf({ ...paper, maxPages: 1e9 });
      expect(seen.done[4]).to.include({ pageCount: pages, truncated: false });
    });

    for (const format of FORMATS) {
      it(`says what a ${format} file will hold before it is built, and can be stopped there`, async () => {
        const grid = await mount({ columns, data: plain(120), rowId: 'id' });
        const seen = exportsOf(grid);
        const files = downloads();
        try {
          const blob = await run(grid, format, { downloadFileName: 'rows' });
          expect(seen.log).to.deep.equal(['start', 'export']);
          const start = { ...seen.starts[0] };
          if (format === 'pdf') {
            expect(start.pageCount).to.equal(seen.done[0].pageCount);
            expect(start.pageCountExact).to.equal(true);
            delete start.pageCount;
            delete start.pageCountExact;
          }
          expect(start).to.deep.equal({ format, rowCount: 120, columnCount: 2, truncated: false });
          expect(blob.size).to.equal(seen.done[0].size);
          expect(files.saved).to.deep.equal([`rows.${format}`]);

          // A page that does not want the file says so: nothing is read, written or saved.
          let reads = 0;
          const data = plain(120).map((record) => ({
            id: record.id,
            get city() {
              reads++;
              return record.city;
            },
          }));
          grid.data = data;
          await grid.whenIdle();
          const before = reads;
          grid.addEventListener('ae-grid-export-start', (event) => event.preventDefault(), {
            once: true,
          });
          let error: unknown;
          let late: Blob | undefined;
          try {
            late = await run(grid, format, { downloadFileName: 'rows' });
          } catch (caught) {
            error = caught;
          }
          expect(late === undefined).to.equal(true);
          expect((error as Error).name).to.equal('AbortError');
          expect(seen.log).to.deep.equal(['start', 'export', 'start']);
          expect(files.saved).to.deep.equal([`rows.${format}`]);
          expect(reads - before).to.equal(0);
        } finally {
          files.restore();
        }
      });

      it(`reports no ${format} file when the export is stopped while its last part is written`, async () => {
        const grid = await mount({ columns, data: plain(40), rowId: 'id' });
        const seen = exportsOf(grid);
        const files = downloads();
        const stop = new AbortController();
        // Stand in for the Blob the file is collected in: the last step before it is reported.
        const RealBlob = window.Blob;
        let built = 0;
        window.Blob = class extends RealBlob {
          constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
            super(parts, options);
            built++;
            stop.abort();
          }
        };
        let error: unknown;
        try {
          await run(grid, format, { downloadFileName: 'rows', signal: stop.signal });
        } catch (caught) {
          error = caught;
        } finally {
          window.Blob = RealBlob;
          files.restore();
        }
        expect(built).to.equal(1);
        expect((error as Error | undefined)?.name).to.equal('AbortError');
        expect(seen.log).to.deep.equal(['start']);
        expect(files.saved).to.deep.equal([]);
      });

      it(`shows a ${format} export from the menu while it runs, and Cancel stops it`, async () => {
        const { slow, data } = slowRows(8000);
        const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
        const seen = exportsOf(grid);
        const files = downloads();
        try {
          slow.on = true;
          await fromMenu(grid, format);
          await until(
            () => /\d of 8,000 rows$/.test(noticeText(grid)),
            'the progress of the export',
          );
          const label = format.toUpperCase();
          expect(noticeText(grid)).to.match(
            new RegExp(`^Exporting to ${label}: [\\d,]+ of 8,000 rows$`),
          );
          const box = (notice(grid) as HTMLElement).getBoundingClientRect();
          const within = grid.getBoundingClientRect();
          expect(box.left).to.be.at.least(within.left);
          expect(box.right).to.be.at.most(within.right);
          expect(box.bottom).to.be.at.most(within.bottom);
          const bar = root(grid).querySelector(
            '[part~="export-progress-bar"]',
          ) as HTMLProgressElement;
          expect(bar.max).to.equal(8000);
          expect(bar.value).to.be.greaterThan(0);
          const button = cancelButton(grid) as HTMLButtonElement;
          expect(await accessibleNode(button)).to.deep.include({ role: 'button', name: 'Cancel' });
          // Nothing was taken from the cell: the notice does not move focus.
          expect(root(grid).activeElement?.getAttribute('role')).to.equal('gridcell');

          const at = button.getBoundingClientRect();
          await mouse(at.left + at.width / 2, at.top + at.height / 2);
          await until(() => notice(grid) === null, 'the notice to close');
          slow.on = false;
          await wait(150);
          expect(live()).to.equal('Export cancelled');
          expect(seen.log).to.deep.equal(['start']);
          expect(files.saved).to.deep.equal([]);
        } finally {
          slow.on = false;
          files.restore();
        }
      });
    }

    it("keeps the start of a nested grid's export inside its detail", async () => {
      const orders = (i: number) =>
        Array.from({ length: 3 }, (_, k) => ({ no: `${i}-${k}`, amount: 10 * (k + 1) }));
      const grid = await mount({
        columns,
        data: plain(6).map((record, i) => ({ ...record, orders: orders(i) })),
        rowId: 'id',
        detail: {
          field: 'orders',
          columns: [{ id: 'no' }, { id: 'amount', type: 'number' }],
          rowId: 'no',
        },
      });
      grid.setDetailExpanded(2, true);
      await grid.whenIdle();
      const nested = grid.getDetailElement(2) as AeGrid;
      await nested.whenIdle();
      const outer = exportsOf(grid);
      const inner = exportsOf(nested);
      // A page that refuses the outer grid's exports does not refuse the nested grid's.
      grid.addEventListener('ae-grid-export-start', (event) => event.preventDefault());
      const blob = await nested.exportCsv();
      expect(await blob.text()).to.equal('no,amount\r\n1-0,10\r\n1-1,20\r\n1-2,30\r\n');
      expect(inner.log).to.deep.equal(['start', 'export']);
      expect(outer.log).to.deep.equal([]);
    });

    it('stops an export from the menu on Escape in a cell', async () => {
      const { slow, data } = slowRows(8000);
      const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
      const seen = exportsOf(grid);
      const files = downloads();
      try {
        slow.on = true;
        await fromMenu(grid, 'csv');
        await until(() => notice(grid) !== null, 'the notice');
        expect(live()).to.equal('Exporting to CSV. Press Escape to cancel.');
        expect(root(grid).activeElement?.getAttribute('role')).to.equal('gridcell');
        await keyPress('Escape');
        await until(() => notice(grid) === null, 'the notice to close');
        slow.on = false;
        await wait(150);
        expect(live()).to.equal('Export cancelled');
        expect(seen.log).to.deep.equal(['start']);
        expect(files.saved).to.deep.equal([]);
      } finally {
        slow.on = false;
        files.restore();
      }
    });

    it('shows no notice for an export from the menu that is done at once', async () => {
      const grid = await mount({ columns, data: plain(50), rowId: 'id', locale: 'en-US' });
      const seen = exportsOf(grid);
      const files = downloads();
      try {
        await fromMenu(grid, 'csv');
        await until(() => seen.done.length === 1, 'the export');
        await wait(600);
        expect(notice(grid) === null).to.equal(true);
        expect(files.saved).to.deep.equal(['export.csv']);
        expect(live()).to.equal('Exported 50 rows to CSV');
      } finally {
        files.restore();
      }
    });

    it('says where it is seen that a PDF from the menu does not hold every row', async () => {
      // 2,000 sheets of A4 hold some 90,000 rows of one line.
      const count = 100_000;
      const grid = await mount({
        columns: [columns[0]],
        data: {
          rowCount: count,
          columns: { id: Float64Array.from({ length: count }, (_, i) => i) },
        },
        locale: 'en-US',
      });
      const seen = exportsOf(grid);
      const files = downloads();
      try {
        await fromMenu(grid, 'pdf');
        await until(() => seen.done.length === 1, 'the export', 20_000);
        expect(seen.starts[0].truncated).to.equal(true);
        expect(seen.starts[0].pageCount).to.be.greaterThan(2000);
        expect(seen.done[0]).to.include({ pageCount: 2000, truncated: true });
        const written = seen.done[0].rowCount.toLocaleString('en-US');
        const text = `Exported the first ${written} rows to PDF; the rest did not fit`;
        expect(noticeText(grid)).to.equal(text);
        expect(live()).to.equal(text);
        expect(files.saved).to.deep.equal(['export.pdf']);
        // It stays until it is closed.
        await wait(700);
        const button = cancelButton(grid) as HTMLButtonElement;
        expect(button.textContent).to.equal('Close');
        // Inside the grid, also when the grid becomes as narrow as a small phone.
        const overflow = () => {
          const box = (notice(grid) as HTMLElement).getBoundingClientRect();
          const within = grid.getBoundingClientRect();
          return [within.left - box.left, box.right - within.right, box.bottom - within.bottom]
            .map((px) => Math.max(0, Math.round(px)))
            .join();
        };
        expect(overflow()).to.equal('0,0,0');
        for (const width of ['280px', '']) {
          grid.style.width = width;
          await wait(100);
          expect(overflow(), width).to.equal('0,0,0');
          const el = notice(grid) as HTMLElement;
          expect(el.scrollWidth - el.clientWidth, width).to.equal(0);
        }
        const at = button.getBoundingClientRect();
        await mouse(at.left + at.width / 2, at.top + at.height / 2);
        await until(() => notice(grid) === null, 'the notice to close');
        // The press moved focus to the button, and the button is gone: focus is in the cell.
        expect(root(grid).activeElement?.getAttribute('role')).to.equal('gridcell');
        // Escape in a cell closes one that stays, too.
        await fromMenu(grid, 'pdf');
        await until(() => seen.done.length === 2, 'the second export', 20_000);
        await wait(700);
        expect(noticeText(grid)).to.equal(text);
        expect(root(grid).activeElement?.getAttribute('role')).to.equal('gridcell');
        await keyPress('Escape');
        await until(() => notice(grid) === null, 'the notice to close on Escape');
      } finally {
        files.restore();
      }
    });

    it('shows the notice inside a right-to-left grid, at its inline end, and it passes the scan', async () => {
      const { slow, data } = slowRows(8000);
      const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
      grid.setAttribute('dir', 'rtl');
      await grid.whenIdle();
      const files = downloads();
      try {
        slow.on = true;
        await fromMenu(grid, 'csv');
        await until(() => /\d of 8,000 rows$/.test(noticeText(grid)), 'the progress of the export');
        const box = (notice(grid) as HTMLElement).getBoundingClientRect();
        const within = grid.getBoundingClientRect();
        expect(box.left).to.be.at.least(within.left);
        expect(box.right).to.be.at.most(within.right);
        expect(box.bottom).to.be.at.most(within.bottom);
        // The inline end of a right-to-left grid is its left half.
        expect(box.left + box.width / 2).to.be.lessThan(within.left + within.width / 2);
        expect(await scan(grid)).to.deep.equal([]);
        await keyPress('Escape');
        await until(() => notice(grid) === null, 'the notice to close');
      } finally {
        slow.on = false;
        files.restore();
      }
    });
  });

  describe('counting find matches without formatting what cannot match', () => {
    /** The next `ae-grid-find` that reports a finished search for a query. */
    function counted(grid: AeGrid, query: string): Promise<AeGridFindEventDetail> {
      return new Promise((resolve) => {
        const listener = (event: Event) => {
          const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
          if (detail.searching || detail.query !== query) return;
          grid.removeEventListener('ae-grid-find', listener);
          resolve(detail);
        };
        grid.addEventListener('ae-grid-find', listener);
      });
    }
    async function count(grid: AeGrid, query: string, more: object = {}): Promise<number> {
      const done = counted(grid, query);
      grid.find = { query, ...more };
      return (await done).matchCount;
    }

    /** Stand in for the two formatters of `Intl`: count the values they are asked to format. */
    function formats(): { dates: number; numbers: number; restore(): void } {
      const tally = { dates: 0, numbers: 0, restore: () => {} };
      const wrap = (proto: object, key: 'dates' | 'numbers') => {
        const real = Object.getOwnPropertyDescriptor(proto, 'format') as PropertyDescriptor;
        Object.defineProperty(proto, 'format', {
          configurable: true,
          get(this: unknown) {
            const format = (real.get as () => (value: unknown) => string).call(this);
            return (value: unknown) => {
              tally[key]++;
              return format(value);
            };
          },
        });
        return () => Object.defineProperty(proto, 'format', real);
      };
      const dates = wrap(Intl.DateTimeFormat.prototype, 'dates');
      const numbers = wrap(Intl.NumberFormat.prototype, 'numbers');
      tally.restore = () => {
        dates();
        numbers();
      };
      return tally;
    }

    const ROWS = 30_000;
    const CITIES = ['Newark', 'Nassau', 'Marlow', 'Sundsvall', 'Jamestown'];
    const big = () => {
      const start = Date.UTC(2019, 0, 1);
      return {
        rowCount: ROWS,
        columns: {
          id: Float64Array.from({ length: ROWS }, (_, i) => 1_000_000 + i * 7),
          when: Float64Array.from({ length: ROWS }, (_, i) => start + i * 1_000_003),
          // Six thousand prices, and nine in ten of the tolls are nothing.
          price: Float64Array.from({ length: ROWS }, (_, i) => 2.5 + ((i * 7919) % 6000) / 100),
          toll: Float64Array.from({ length: ROWS }, (_, i) => (i % 10 === 0 ? 5.76 : 0)),
          city: Array.from({ length: ROWS }, (_, i) => CITIES[i % CITIES.length]),
        },
      };
    };
    const money = { kind: 'currency' as const, currency: 'USD' };
    const bigColumns = [
      { id: 'id', type: 'number' as const, format: { kind: 'number' as const } },
      {
        id: 'when',
        type: 'date' as const,
        format: {
          kind: 'date' as const,
          dateStyle: 'medium' as const,
          timeStyle: 'short' as const,
          timeZone: 'America/New_York',
        },
      },
      { id: 'price', type: 'number' as const, format: money },
      { id: 'toll', type: 'number' as const, format: money },
      { id: 'share', formula: '[toll] / [price]', format: { kind: 'percent' as const } },
      { id: 'per', formula: '[price] * 3', format: money, cell: { kind: 'badge' as const } },
      { id: 'city' },
    ];

    it('formats no date and no number for a word that none of them shows', async function () {
      this.timeout(30_000);
      const grid = await mount({ columns: bigColumns, data: big(), locale: 'en-US' });
      // (The first search of a date format looks at what its dates are made of.)
      expect(await count(grid, 'Sundsvall')).to.equal(ROWS / 5);
      const tally = formats();
      try {
        // "Nassau" is made of letters that months and days have, and is in none of them.
        expect(await count(grid, 'Nassau')).to.equal(ROWS / 5);
        expect(await count(grid, 'nassau x')).to.equal(0);
      } finally {
        tally.restore();
      }
      // Only the cells on the screen were formatted (they are painted with their marks).
      expect(tally.dates).to.be.at.most(300);
      expect(tally.numbers).to.be.at.most(1500);
    });

    it('formats a price once, however many rows have it, and no number for an id of five digits', async function () {
      this.timeout(30_000);
      const grid = await mount({ columns: bigColumns, data: big(), locale: 'en-US' });
      expect(await count(grid, 'Sundsvall')).to.equal(ROWS / 5);
      const tally = formats();
      let cents = 0;
      let longId = 0;
      try {
        // A text that prices have: every price is looked at, each one once.
        cents = await count(grid, '.77', { columns: ['price', 'toll'] });
        const afterPrices = tally.numbers;
        expect(afterPrices).to.be.at.most(6000 + 1500);
        // Five digits in a row are in no number that is written "1,098,765" or "$98.76".
        longId = await count(grid, '98765');
        expect(tally.numbers - afterPrices).to.be.at.most(1500);
        expect(tally.dates).to.be.at.most(300);
      } finally {
        tally.restore();
      }
      const data = big();
      const prices = [...data.columns.price].filter((value) => value.toFixed(2).endsWith('.77'));
      expect(cents).to.equal(prices.length);
      expect(longId).to.equal(0);
    });

    // What the grid shows is the measure: every query is counted over the text of the cells.
    const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    function shown(grid: AeGrid): string[] {
      const texts: string[] = [];
      for (const line of rows(grid)) {
        for (const cell of line.querySelectorAll('[role="gridcell"]')) {
          texts.push(cell.textContent ?? '');
        }
      }
      return texts;
    }
    function reference(texts: string[], query: string, matchCase: boolean): number {
      if (matchCase) return texts.filter((text) => text.includes(query)).length;
      const test = new RegExp(escape(query), 'iu');
      return texts.filter((text) => test.test(text)).length;
    }

    /** Queries made from the texts themselves, and their near misses. */
    function queriesFrom(texts: string[], random: () => number): string[] {
      const queries = new Set<string>();
      const all = texts.join('\n');
      for (const char of new Set(all)) if (char !== '\n') queries.add(char);
      const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
      const filled = texts.filter((text) => text.length > 0);
      for (let i = 0; i < 90; i++) {
        const chars = [...pick(filled)];
        const length = 2 + Math.floor(random() * 5);
        const start = Math.floor(random() * Math.max(1, chars.length - length + 1));
        const piece = chars.slice(start, start + length).join('');
        if (piece.includes('\n') || piece === '') continue;
        queries.add(piece);
        // A near miss: one character of it is another one of the texts.
        const other = [...piece];
        other[Math.floor(random() * other.length)] = pick([...pick(filled)]);
        queries.add(other.join(''));
      }
      for (const word of all.match(/[\p{L}\p{M}]+/gu) ?? []) {
        if (queries.size > 260) break;
        queries.add(word);
        queries.add(word.slice(1));
        queries.add(`${word}${word.slice(-1)}`);
      }
      for (const run of all.match(/\p{Nd}+/gu) ?? []) {
        if (queries.size > 330) break;
        queries.add(run);
        queries.add(`${run}${run.slice(-1)}`);
      }
      for (const fixed of [
        'zzzz',
        'Nassau',
        '98765',
        '1234567',
        'mar',
        'AM',
        'pm',
        '00',
        '-0',
        'e+',
        'NaN',
      ]) {
        queries.add(fixed);
      }
      return [...queries].filter((query) => query !== '');
    }

    function mulberry(seed: number): () => number {
      let a = seed;
      return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    const COUNT = 260;
    function varied(random: () => number) {
      const base = Date.UTC(2021, 0, 1);
      const odd = [
        null,
        'not a date',
        '',
        -62_200_000_000_000, // before year 1
        -62_135_596_800_000, // the first day of year 1
        253_402_300_799_000, // the last day of 9999
        300_000_000_000_000, // a year of five digits
        8.64e15,
        9e15, // no date at all
        Number.NaN,
        '2024-02-29T23:30:00Z',
        new Date(Date.UTC(2020, 11, 31, 12)),
        new Date(Number.NaN),
        true,
      ];
      const numbers = [
        0,
        -0,
        0.5,
        -0.004,
        1234,
        9999,
        98765,
        1234567.891,
        -42,
        1e21,
        1e-7,
        2 ** 53,
      ];
      return Array.from({ length: COUNT }, (_, i) => {
        const moment = base + Math.floor(random() * 3 * 365 * 86_400_000);
        return {
          id: i + 1,
          at: i % 9 === 8 ? odd[(i >> 3) % odd.length] : moment,
          day: i % 11 === 10 ? odd[(i >> 2) % odd.length] : new Date(moment).toISOString(),
          zoned: moment,
          plain: i % 7 === 6 ? odd[i % odd.length] : moment,
          amount:
            i % 6 === 5
              ? [null, 'n/a', Number.NaN, Number.POSITIVE_INFINITY, '12abc', 10n ** 20n][i % 6]
              : i % 4 === 0
                ? numbers[(i >> 2) % numbers.length]
                : Math.round((random() - 0.3) * 10 ** Math.floor(random() * 9) * 100) / 100,
          count: Math.floor(random() * 2_000_000),
          rate: random() < 0.1 ? 0 : Math.round(random() * 1000) / 1000,
          label: ['Marlow', 'Sunday roast', 'PM shift', 'Jan', '2021', ''][i % 6],
        };
      });
    }
    const variedColumns = (zone: string) => [
      { id: 'id', type: 'number' as const },
      {
        id: 'at',
        type: 'date' as const,
        format: {
          kind: 'date' as const,
          dateStyle: 'full' as const,
          timeStyle: 'short' as const,
          timeZone: zone,
        },
      },
      { id: 'day', type: 'date' as const },
      {
        id: 'zoned',
        type: 'date' as const,
        format: {
          kind: 'date' as const,
          dateStyle: 'short' as const,
          timeStyle: 'long' as const,
          timeZone: zone,
        },
      },
      {
        id: 'plain',
        format: {
          kind: 'date' as const,
          dateStyle: 'medium' as const,
          timeStyle: 'medium' as const,
          timeZone: 'UTC',
        },
      },
      {
        id: 'amount',
        type: 'number' as const,
        format: { kind: 'currency' as const, currency: 'EUR' },
      },
      {
        id: 'count',
        type: 'number' as const,
        format: { kind: 'number' as const, useGrouping: false },
      },
      {
        id: 'grouped',
        formula: 'IF([count] > 1500000, "over", IF([rate] = 0, [count] / [rate], [count] * 7))',
        format: { kind: 'number' as const, maximumFractionDigits: 6 },
      },
      {
        id: 'rate',
        type: 'number' as const,
        format: { kind: 'percent' as const, maximumFractionDigits: 1 },
      },
      {
        id: 'compact',
        formula: '[count] * 1000',
        format: { kind: 'number' as const, notation: 'compact' as const },
        cell: { kind: 'badge' as const },
      },
      { id: 'label' },
    ];

    it('counts a run of digits in numbers that are written with many decimals', async () => {
      const values = [1e-19, 1.5e-7, 1 / 3, 2e-10 / 3, 123456.789, 12345678, 1e21, 0, 1e-30, 7e-24];
      const kept = [0, 1, 2, 3, 6, 10, 16, 17, 18, 19, 20, 21, 30, 100];
      const grid = await mount(
        {
          columns: [
            ...kept.map((digits) => ({
              id: `f${digits}`,
              type: 'number' as const,
              width: 60,
              format: { kind: 'number' as const, maximumFractionDigits: digits },
            })),
            {
              id: 'p',
              type: 'number' as const,
              width: 60,
              format: { kind: 'percent' as const, maximumFractionDigits: 20 },
            },
            {
              id: 'c',
              type: 'number' as const,
              width: 60,
              format: { kind: 'currency' as const, currency: 'JPY', maximumFractionDigits: 19 },
            },
          ],
          data: values.map((value, id) => ({
            id,
            p: value,
            c: value,
            ...Object.fromEntries(kept.map((digits) => [`f${digits}`, value])),
          })),
          rowId: 'id',
          locale: 'en-US',
        },
        { width: 1100, height: 400 },
      );
      const texts = shown(grid);
      expect(texts.length).to.equal(values.length * (kept.length + 2));
      // 1e-19 with nineteen decimals or more is eighteen zeros and a one.
      expect(await count(grid, '0'.repeat(18))).to.equal(reference(texts, '0'.repeat(18), false));
      expect(reference(texts, '0'.repeat(18), false)).to.equal(3);
      const wrong: string[] = [];
      const queries = new Set<string>();
      for (let length = 2; length <= 31; length++) {
        queries.add('0'.repeat(length));
        queries.add(`${'0'.repeat(length - 1)}1`);
        queries.add('3'.repeat(length));
        queries.add(`.${'0'.repeat(length)}`);
      }
      for (const run of texts.join(' ').match(/\d+/g) ?? []) {
        queries.add(run);
        queries.add(`${run}0`);
      }
      for (const query of queries) {
        const got = await count(grid, query);
        const want = reference(texts, query, false);
        if (got !== want) wrong.push(`${query}: ${got}, not ${want}`);
      }
      expect(wrong.slice(0, 12)).to.deep.equal([]);
    });

    for (const [locale, zone] of [
      ['en-US', 'America/New_York'],
      ['de-DE', 'Asia/Kolkata'],
      ['es-ES', 'America/Santiago'],
      ['ja-JP', 'Asia/Tokyo'],
      ['zh-TW', 'Asia/Taipei'],
      ['ar-EG', 'Africa/Cairo'],
      ['th-TH', 'Asia/Bangkok'],
      ['en-IN', 'Asia/Kathmandu'],
    ]) {
      it(`counts what the cells show for queries made of their texts (${locale}, ${zone})`, async function () {
        this.timeout(120_000);
        const random = mulberry(locale.length * 7919 + zone.length);
        const grid = await mount(
          {
            columns: variedColumns(zone),
            data: varied(random),
            rowId: 'id',
            locale,
            rowHeight: 28,
          },
          { width: 1900, height: 28 * (COUNT + 3) },
        );
        await grid.whenIdle();
        const texts = shown(grid);
        expect(texts.length).to.equal(COUNT * 11);
        const queries = queriesFrom(texts, random);
        expect(queries.length).to.be.greaterThan(150);
        const wrong: string[] = [];
        for (const [index, query] of queries.entries()) {
          const matchCase = index % 5 === 4;
          const got = await count(grid, query, { matchCase });
          const want = Math.min(10_000, reference(texts, query, matchCase));
          if (got !== want)
            wrong.push(
              `${JSON.stringify(query)}${matchCase ? ' (case)' : ''}: ${got}, not ${want}`,
            );
        }
        expect(wrong.slice(0, 12)).to.deep.equal([]);
      });
    }
  });
});
