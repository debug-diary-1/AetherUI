import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridGroupRowInfo } from '../src/index';
import { mount, root } from './helpers';

/**
 * Longest stretch during which the main thread did not get to run a queued task. A task that
 * blocks the page for a second shows as a gap of a second.
 */
function heartbeat() {
  let last = performance.now();
  let longest = 0;
  let running = true;
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
    if (running) channel.port2.postMessage(0);
    else channel.port1.close();
  };
  channel.port2.postMessage(0);
  return {
    stop(): number {
      running = false;
      return Math.max(longest, performance.now() - last);
    },
  };
}

/** Generous on purpose: other work runs on the test machine. A frozen page is far above it. */
const LONGEST_TASK_MS = 300;
const N = 1_000_000;
const BASE = 1234567890123000000n;

function key(grid: AeGrid, rowIndex: number): string {
  const info = grid.getRow(rowIndex) as AeGridGroupRowInfo | null;
  return info && info.kind === 'group' ? String(info.group.key) : `not a group: ${rowIndex}`;
}

function idAt(grid: AeGrid, rowIndex: number): string {
  const data = grid.getRow(rowIndex)?.data as { id?: unknown } | null | undefined;
  return String(data ? data.id : undefined);
}

describe('ae-grid fixes: grouping by a column of unique big integers', () => {
  it('groups 1,000,000 unique 19-digit ids of a BigInt64Array without freezing the page', async function () {
    this.timeout(120_000);
    const id = new BigInt64Array(N);
    const seen = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const k = (i * 7919) % N;
      seen[k] = 1;
      id[i] = BASE + BigInt(k);
    }
    expect(seen.indexOf(0)).to.equal(-1);
    const amount = new Float64Array(N).map((_, i) => i % 100);
    const grid = await mount(
      {
        columns: [
          { id: 'id', type: 'number', width: 240 },
          { id: 'amount', type: 'number', aggregate: 'sum' },
        ],
        data: { columns: { id, amount }, rowCount: N },
      },
      { width: 600, height: 400 },
    );
    const beat = heartbeat();
    grid.group = [{ column: 'id' }];
    await grid.whenIdle();
    const longest = beat.stop();
    expect(grid.filteredRowCount).to.equal(N);
    expect(grid.rowCount).to.equal(N);
    // One group per id, in exact ascending order: neighbours differ only in the last digits.
    expect([0, 1, 2, 3].map((i) => key(grid, i))).to.deep.equal([
      '1234567890123000000',
      '1234567890123000001',
      '1234567890123000002',
      '1234567890123000003',
    ]);
    expect(key(grid, N - 1)).to.equal('1234567890123999999');
    grid.scrollToRow(500_000);
    await grid.whenIdle();
    expect(key(grid, 500_000)).to.equal('1234567890123500000');
    expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
    expect(longest, 'longest main-thread task while grouping (ms)').to.be.lessThan(LONGEST_TASK_MS);

    // Sorting and an exact filter on the same column do not freeze either.
    const again = heartbeat();
    grid.group = [];
    grid.sort = [{ column: 'id', direction: 'desc' }];
    grid.filters = { id: { kind: 'number', op: 'gte', value: '1234567890123999990' } };
    await grid.whenIdle();
    const second = again.stop();
    expect(grid.rowCount).to.equal(10);
    expect(idAt(grid, 0)).to.equal('1234567890123999999');
    expect(idAt(grid, 9)).to.equal('1234567890123999990');
    expect(second, 'longest main-thread task while sorting and filtering (ms)').to.be.lessThan(
      LONGEST_TASK_MS,
    );
  });

  it('groups 1,000,000 row objects by unique digit-string ids without freezing the page', async function () {
    this.timeout(120_000);
    const data: Array<{ id: string; n: number }> = [];
    for (let i = 0; i < N; i++) data.push({ id: String(BASE + BigInt(i)), n: i });
    // Not in order: reverse the second half.
    for (let a = N / 2, b = N - 1; a < b; a++, b--) {
      const swap = data[a];
      data[a] = data[b];
      data[b] = swap;
    }
    const grid = await mount(
      {
        columns: [
          { id: 'id', type: 'number', width: 240, aggregate: 'max' },
          { id: 'n', type: 'number', aggregate: 'count' },
        ],
        data,
      },
      { width: 600, height: 400 },
    );
    const beat = heartbeat();
    grid.group = [{ column: 'id', direction: 'desc' }];
    grid.grandTotal = true;
    await grid.whenIdle();
    const longest = beat.stop();
    expect(grid.filteredRowCount).to.equal(N);
    expect(grid.rowCount).to.equal(N + 1);
    expect([0, 1, 2].map((i) => key(grid, i))).to.deep.equal([
      '1234567890123999999',
      '1234567890123999998',
      '1234567890123999997',
    ]);
    expect(key(grid, N - 1)).to.equal('1234567890123000000');
    const total = grid.getRow(N) as { kind: string; aggregates: Record<string, unknown> };
    expect(total.kind).to.equal('total');
    expect(String(total.aggregates.id)).to.equal('1234567890123999999');
    expect(total.aggregates.n).to.equal(N);
    expect(longest, 'longest main-thread task while grouping (ms)').to.be.lessThan(LONGEST_TASK_MS);
  });

  it('gives the same groups, sums and order below the Worker threshold', async () => {
    // 3,000 rows run in the main-thread core: the exact path must agree with a reference.
    const n = 3000;
    const values: Array<bigint | number | string | null> = [];
    for (let i = 0; i < n; i++) {
      const h = (Math.imul(i + 1, 2654435761) >>> 0) % 40;
      values.push(
        h === 0
          ? null
          : h % 4 === 0
            ? 9007199254740992n + BigInt(h)
            : h % 4 === 1
              ? String(9007199254740992n + BigInt(h))
              : h % 4 === 2
                ? h
                : -h - 0.5,
      );
    }
    const data = values.map((v, i) => ({ v, w: i % 7 }));
    const grid = await mount({
      columns: [
        { id: 'v', type: 'number', aggregate: 'countDistinct' },
        { id: 'w', type: 'number', aggregate: 'sum' },
      ],
      data,
      group: [{ column: 'v' }],
      grandTotal: true,
    });
    const exact = (v: bigint | number | string | null) =>
      v === null ? null : typeof v === 'number' ? v : BigInt(v);
    const reference = new Map<string, { key: bigint | number | null; sum: number }>();
    for (const row of data) {
      const k = exact(row.v);
      const name = String(k);
      const entry = reference.get(name) ?? { key: k, sum: 0 };
      entry.sum += row.w;
      reference.set(name, entry);
    }
    const ordered = [...reference.values()]
      .filter((entry) => entry.key !== null)
      .sort((a, b) =>
        (a.key as number) < (b.key as number) ? -1 : (a.key as number) > (b.key as number) ? 1 : 0,
      );
    const blank = reference.get('null');
    if (blank) ordered.push(blank);
    const shown: string[] = [];
    const sums: number[] = [];
    for (let i = 0; i < grid.rowCount - 1; i++) {
      const info = grid.getRow(i) as AeGridGroupRowInfo;
      shown.push(String(info.group.key));
      sums.push(info.group.aggregates.w as number);
    }
    expect(shown).to.deep.equal(ordered.map((entry) => String(entry.key)));
    expect(sums).to.deep.equal(ordered.map((entry) => entry.sum));
    const total = grid.getRow(grid.rowCount - 1) as { aggregates: Record<string, unknown> };
    expect(total.aggregates.v).to.equal(ordered.length - (blank ? 1 : 0));
  });
});
