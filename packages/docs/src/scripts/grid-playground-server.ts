// The "server" of the playground's second grid. A grid with `remote` set asks for blocks of rows;
// whoever has the rows does what that grid cannot: the sorting, the groups with their counts and
// averages, the total, and cutting the result into blocks or pages. Here the page has the rows.

import type {
  AeGridGroupItem,
  AeGridRowsRequestEventDetail,
  AeGridRowsResponse,
  AeGridSortItem,
} from '@aetherui-kit/grid';
import type { Trips } from './grid-playground-data';

export const REMOTE_FIELDS = [
  'trip',
  'pickup',
  'payment',
  'rate',
  'distance',
  'fare',
  'tip',
  'total',
] as const;
type Field = (typeof REMOTE_FIELDS)[number];
type Values = ArrayLike<number | string>;
type GroupPath = [column: Field, key: string | number][];
type Aggregates = NonNullable<AeGridRowsRequestEventDetail['aggregates']>;

interface Tally {
  count: number;
  sums: number[];
  mins: number[];
  maxs: number[];
}

export interface TripServer {
  /** The answer to one request of the grid. */
  answer(request: AeGridRowsRequestEventDetail): AeGridRowsResponse;
  /** Drops what was worked out so far: a row of the data has moved or changed. */
  forget(): void;
}

const isField = (column: string): column is Field =>
  (REMOTE_FIELDS as readonly string[]).includes(column);

/** A small cache: the answers to the last few questions. */
function kept<T>(cache: Map<string, T>, id: string, make: () => T, most: number): T {
  let value = cache.get(id);
  if (value === undefined) {
    value = make();
    const oldest = cache.keys().next();
    if (cache.size >= most && !oldest.done) cache.delete(oldest.value);
    cache.set(id, value);
  }
  return value;
}

export function createTripServer(data: Trips): TripServer {
  const columns = data.columns as Record<Field, Values>;
  const rowCount = data.rowCount;
  const ranks = new Map<Field, Uint8Array>();
  const orders = new Map<string, Uint32Array>();
  const members = new Map<string, Uint32Array>();
  const levels = new Map<string, { key: string | number; tally: Tally }[]>();

  // A text column as a number per row, so that text sorts like the numbers do.
  const sortKeys = (column: Field): ArrayLike<number> => {
    const values = columns[column];
    if (typeof values[0] !== 'string') return values as ArrayLike<number>;
    let rank = ranks.get(column);
    if (!rank) {
      const names = [...new Set(values as ArrayLike<string> & Iterable<string>)].sort();
      const at = new Map(names.map((name, i) => [name, i]));
      rank = new Uint8Array(rowCount);
      for (let i = 0; i < rowCount; i++) rank[i] = at.get(values[i] as string) ?? 0;
      ranks.set(column, rank);
    }
    return rank;
  };

  // All rows in the order the sort asks for; null means the order of the data.
  const orderFor = (sort: AeGridSortItem[]): Uint32Array | null => {
    const known = sort.filter((item) => isField(item.column));
    if (!known.length) return null;
    return kept(
      orders,
      JSON.stringify(known),
      () => {
        const keys = known.map(
          (item) => [sortKeys(item.column as Field), item.direction === 'desc' ? -1 : 1] as const,
        );
        const order = new Uint32Array(rowCount);
        for (let i = 0; i < rowCount; i++) order[i] = i;
        return order.sort((a, b) => {
          for (const [values, sign] of keys) {
            const difference = values[a] - values[b];
            if (difference) return difference * sign;
          }
          return a - b;
        });
      },
      3,
    );
  };

  // The rows of one group in that order; with an empty path, all rows.
  const rowsIn = (path: GroupPath, sort: AeGridSortItem[]): Uint32Array | null => {
    const order = orderFor(sort);
    if (!path.length) return order;
    return kept(
      members,
      JSON.stringify([path, sort]),
      () => {
        const out: number[] = [];
        for (let r = 0; r < rowCount; r++) {
          const i = order ? order[r] : r;
          if (path.every(([column, key]) => columns[column][i] === key)) out.push(i);
        }
        return Uint32Array.from(out);
      },
      6,
    );
  };

  // Sum, count, smallest and largest of every aggregated column over some rows.
  const tally = (sources: Values[]): Tally => ({
    count: 0,
    sums: sources.map(() => 0),
    mins: sources.map(() => Infinity),
    maxs: sources.map(() => -Infinity),
  });
  const add = (to: Tally, sources: Values[], i: number) => {
    to.count++;
    for (let k = 0; k < sources.length; k++) {
      const value = Number(sources[k][i]);
      to.sums[k] += value;
      if (value < to.mins[k]) to.mins[k] = value;
      if (value > to.maxs[k]) to.maxs[k] = value;
    }
  };
  const valuesOf = (of: Tally, aggregates: Aggregates): Record<string, number | null> =>
    Object.fromEntries(
      aggregates.map((item, k) => {
        if (item.aggregate === 'count') return [item.column, of.count];
        if (!of.count) return [item.column, null];
        if (item.aggregate === 'avg') return [item.column, of.sums[k] / of.count];
        if (item.aggregate === 'min') return [item.column, of.mins[k]];
        if (item.aggregate === 'max') return [item.column, of.maxs[k]];
        return [item.column, of.sums[k]];
      }),
    );
  const sourcesOf = (aggregates: Aggregates): Values[] =>
    aggregates.map((item) => (isField(item.column) ? columns[item.column] : []));

  // The groups one level down from a path: key, number of rows, and what the group rows show.
  const groupsIn = (
    path: GroupPath,
    level: AeGridGroupItem,
    aggregates: Aggregates,
    sort: AeGridSortItem[],
  ) => {
    const sources = sourcesOf(aggregates);
    const all = kept(
      levels,
      JSON.stringify([path, level.column, aggregates]),
      () => {
        const rows = rowsIn(path, []);
        const keys = columns[level.column as Field];
        const found = new Map<string | number, Tally>();
        const count = rows ? rows.length : rowCount;
        for (let r = 0; r < count; r++) {
          const i = rows ? rows[r] : r;
          let group = found.get(keys[i]);
          if (!group) found.set(keys[i], (group = tally(sources)));
          add(group, sources, i);
        }
        return [...found].map(([key, of]) => ({ key, tally: of }));
      },
      12,
    );
    const direction =
      level.direction ?? sort.find((item) => item.column === level.column)?.direction ?? 'asc';
    const byKey = (a: { key: string | number }, b: { key: string | number }) =>
      a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    const by =
      level.orderBy === 'count'
        ? (a: (typeof all)[number], b: (typeof all)[number]) =>
            a.tally.count - b.tally.count || byKey(a, b)
        : byKey;
    return [...all]
      .sort((a, b) => (direction === 'desc' ? -by(a, b) : by(a, b)))
      .map((group) => ({
        key: group.key,
        count: group.tally.count,
        aggregates: valuesOf(group.tally, aggregates),
      }));
  };

  return {
    answer(request) {
      const { startRow, endRow, sort } = request;
      const group = (request.group ?? []).filter((level) => isField(level.column));
      const groupKeys = request.groupKeys ?? [];
      const aggregates = request.aggregates ?? [];
      const path: GroupPath = groupKeys.map((key, i) => [
        group[i].column as Field,
        key as string | number,
      ]);
      const out: AeGridRowsResponse = {};
      if (groupKeys.length < group.length) {
        // a level of groups
        const groups = groupsIn(path, group[groupKeys.length], aggregates, sort);
        out.groups = groups.slice(startRow, endRow);
        out.rowCount = groups.length;
      } else {
        // rows: of everything, or of the innermost group
        const rows = rowsIn(path, sort);
        const count = rows ? rows.length : rowCount;
        const block: Record<string, unknown>[] = [];
        for (let r = startRow; r < Math.min(endRow, count); r++) {
          const i = rows ? rows[r] : r;
          const row: Record<string, unknown> = {};
          for (const field of REMOTE_FIELDS) row[field] = columns[field][i];
          block.push(row);
        }
        out.rows = block;
        out.rowCount = count;
      }
      if (request.grandTotal && !groupKeys.length) {
        // the total row is asked for with the top level
        const sources = sourcesOf(aggregates);
        const all = tally(sources);
        for (let i = 0; i < rowCount; i++) add(all, sources, i);
        out.total = { count: rowCount, aggregates: valuesOf(all, aggregates) };
      }
      return out;
    },
    forget() {
      for (const cache of [ranks, orders, members, levels]) cache.clear();
    },
  };
}
