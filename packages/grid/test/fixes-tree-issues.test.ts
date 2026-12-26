import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridTreeIssues } from '../src/index';
import { mount } from './helpers';

const columns = [{ id: 'id' }, { id: 'parent' }, { id: 'n', type: 'number' as const }];
const tree = { parentField: 'parent' };

/** Run `work`; return what console.warn logged and the tree-issue events of `grid()`. */
async function watch(grid: () => AeGrid | undefined, work: () => Promise<void> | void) {
  const warnings: string[] = [];
  const events: AeGridTreeIssues[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  };
  const onIssues = (event: Event) => events.push((event as CustomEvent<AeGridTreeIssues>).detail);
  document.addEventListener('ae-grid-tree-issues', onIssues);
  try {
    await work();
    await grid()?.whenIdle();
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    console.warn = original;
    document.removeEventListener('ae-grid-tree-issues', onIssues);
  }
  return { warnings: warnings.filter((text) => text.includes('tree')), events };
}

const broken = () => [
  { id: 'root', parent: null, n: 1 },
  { id: 'child', parent: 'root', n: 2 },
  { id: 'blank', parent: '', n: 3 },
  { id: 'orphan', parent: 'ghost', n: 4 },
  { id: 'narcissus', parent: 'narcissus', n: 5 },
  // A loop of three and a loop of two.
  { id: 'a', parent: 'c', n: 6 },
  { id: 'b', parent: 'a', n: 7 },
  { id: 'c', parent: 'b', n: 8 },
  { id: 'x', parent: 'y', n: 9 },
  { id: 'y', parent: 'x', n: 10 },
  { id: 'orphan2', parent: 'ghost2', n: 11 },
];

describe('ae-grid fixes: broken trees are repaired and reported', () => {
  it('warns once with counts, and exposes which rows were repaired', async () => {
    let grid!: AeGrid;
    const first = await watch(
      () => grid,
      async () => {
        grid = await mount({ columns, data: broken(), rowId: 'id', tree });
        grid.expandAll();
      },
    );
    // The repair is unchanged: every row is shown, the broken ones as roots.
    expect(grid.rowCount).to.equal(11);
    expect(first.warnings.length).to.equal(1);
    expect(first.warnings[0]).to.match(/2 rows? .*parent.* not .*found|2 .*missing/i);
    expect(first.warnings[0]).to.contain('1 row');
    expect(first.warnings[0]).to.contain('2 loops');

    const issues = grid.treeIssues as AeGridTreeIssues;
    expect(issues.missingParent).to.deep.equal({ count: 2, rowIds: ['orphan', 'orphan2'] });
    expect(issues.selfParent).to.deep.equal({ count: 1, rowIds: ['narcissus'] });
    expect(issues.cycle.count).to.equal(2);
    expect(issues.cycle.rowIds.length).to.equal(2);
    expect(['a', 'b', 'c']).to.include(issues.cycle.rowIds[0]);
    expect(['x', 'y']).to.include(issues.cycle.rowIds[1]);
    // The rows named are the ones that became roots.
    for (const id of [
      ...issues.missingParent.rowIds,
      ...issues.selfParent.rowIds,
      ...issues.cycle.rowIds,
    ]) {
      const index = grid.getRowIds().indexOf(id);
      const info = grid.getRow(index);
      expect(info && !info.kind ? info.tree?.level : -1, String(id)).to.equal(0);
    }
    // Plain data, the same in the event, fired once.
    expect(JSON.parse(JSON.stringify(issues))).to.deep.equal(issues);
    expect(first.events).to.deep.equal([issues]);

    // Sorting, filtering and collapsing show the same tree: nothing is reported again.
    const again = await watch(
      () => grid,
      async () => {
        grid.sort = [{ column: 'n', direction: 'desc' }];
        await grid.whenIdle();
        grid.filters = { n: { kind: 'number', op: 'gt', value: 2 } };
        await grid.whenIdle();
        grid.collapseAll();
        grid.filters = {};
      },
    );
    expect(again.warnings).to.deep.equal([]);
    expect(again.events).to.deep.equal([]);
    expect(grid.treeIssues).to.deep.equal(issues);

    // New data is looked at anew.
    const replaced = await watch(
      () => grid,
      () => {
        grid.data = broken().slice(0, 4);
      },
    );
    expect(replaced.warnings.length).to.equal(1);
    expect(replaced.events).to.deep.equal([
      {
        missingParent: { count: 1, rowIds: ['orphan'] },
        selfParent: { count: 0, rowIds: [] },
        cycle: { count: 0, rowIds: [] },
      },
    ]);

    // Sound data: no warning, the read path says null, and the event says the issues are gone.
    const sound = await watch(
      () => grid,
      () => {
        grid.data = broken().slice(0, 3);
      },
    );
    expect(sound.warnings).to.deep.equal([]);
    expect(grid.treeIssues).to.equal(null);
    expect(sound.events).to.deep.equal([
      {
        missingParent: { count: 0, rowIds: [] },
        selfParent: { count: 0, rowIds: [] },
        cycle: { count: 0, rowIds: [] },
      },
    ]);
  });

  it('says nothing about a sound tree or a flat list', async () => {
    let grid!: AeGrid;
    const seen = await watch(
      () => grid,
      async () => {
        grid = await mount({ columns, data: broken().slice(0, 3), rowId: 'id', tree });
        grid.expandAll();
        await grid.whenIdle();
        grid.tree = null;
        await grid.whenIdle();
        // Broken links are no issue while the rows are not a tree.
        grid.data = broken().filter((row) => row.id !== 'narcissus');
      },
    );
    expect(seen.warnings).to.deep.equal([]);
    expect(seen.events).to.deep.equal([]);
    expect(grid.treeIssues).to.equal(null);
    // Turning the tree on reports them; turning it off clears the read path.
    const on = await watch(
      () => grid,
      () => {
        grid.tree = tree;
      },
    );
    expect(on.warnings.length).to.equal(1);
    expect(on.events.length).to.equal(1);
    expect(grid.treeIssues?.cycle.count).to.equal(2);
    grid.tree = null;
    await grid.whenIdle();
    expect(grid.treeIssues).to.equal(null);
  });

  it('reports rows identified by their index, and after an edit', async () => {
    let grid!: AeGrid;
    const data = [
      { name: 'r', parent: null },
      { name: 'ok', parent: 0 },
      { name: 'far', parent: 99 },
      { name: 'self', parent: 3 },
      { name: 'half', parent: 0.5 },
      { name: 'neg', parent: -1 },
    ];
    const seen = await watch(
      () => grid,
      async () => {
        grid = await mount({
          columns: [{ id: 'name' }, { id: 'parent', type: 'number', editable: true }],
          data,
          tree,
        });
      },
    );
    expect(seen.warnings.length).to.equal(1);
    expect(grid.treeIssues).to.deep.equal({
      missingParent: { count: 3, rowIds: [2, 4, 5] },
      selfParent: { count: 1, rowIds: [3] },
      cycle: { count: 0, rowIds: [] },
    });
    // Repairing one link through the grid changes what is reported.
    const edited = await watch(
      () => grid,
      () => {
        grid.applyEdits([{ rowId: 2, columnId: 'parent', value: 1 }]);
      },
    );
    expect(grid.treeIssues?.missingParent).to.deep.equal({ count: 2, rowIds: [4, 5] });
    expect(edited.events.length).to.equal(1);
    expect(edited.warnings.length).to.equal(1);
  });

  it('bounds the lists on 120,000 rows counted in the Worker', async function () {
    this.timeout(60_000);
    const n = 120_000;
    const id = new Float64Array(n);
    const parent = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      id[i] = i + 1;
      // Every 100th row names a parent that does not exist; every 1000th names itself.
      parent[i] = i === 0 ? NaN : i % 1000 === 7 ? i + 1 : i % 100 === 3 ? -5 : 1;
    }
    let grid!: AeGrid;
    const seen = await watch(
      () => grid,
      async () => {
        grid = await mount({
          columns: [
            { id: 'id', type: 'number' },
            { id: 'parent', type: 'number' },
          ],
          data: { columns: { id, parent }, rowCount: n },
          rowId: 'id',
          tree,
        });
      },
    );
    const issues = grid.treeIssues as AeGridTreeIssues;
    expect(issues.missingParent.count).to.equal(1200);
    expect(issues.selfParent.count).to.equal(120);
    expect(issues.missingParent.rowIds.length).to.equal(100);
    expect(issues.selfParent.rowIds.length).to.equal(100);
    expect(issues.missingParent.rowIds.slice(0, 3)).to.deep.equal([4, 104, 204]);
    expect(issues.selfParent.rowIds.slice(0, 2)).to.deep.equal([8, 1008]);
    expect(seen.warnings.length).to.equal(1);
    expect(seen.warnings[0]).to.contain('1200');
    expect(seen.events.length).to.equal(1);
  });
});
