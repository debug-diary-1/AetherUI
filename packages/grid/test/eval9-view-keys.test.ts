/**
 * A view that carries the page under keys the grid does not read (`view.page`, `view.pageSize`)
 * is applied without them, and the grid says once where the page is: `view.pagination`.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, people, peopleColumns, root } from './helpers';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const q = <T extends HTMLElement>(grid: AeGrid, selector: string) =>
  root(grid).querySelector(selector) as T | null;

describe('ae-grid view: page keys the grid does not read', () => {
  async function warnings(work: () => Promise<void> | void): Promise<string[]> {
    const seen: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => {
      seen.push(args.map(String).join(' '));
    };
    try {
      await work();
    } finally {
      console.warn = original;
    }
    return seen;
  }
  const data = people(600);

  it('says once that the page of a view is view.pagination, and reads that', async () => {
    const grid = await mount(
      { columns: peopleColumns, data, rowId: 'id', pagination: { pageSize: 50 } },
      { width: 900, height: 400 },
    );
    await grid.whenIdle();
    const said = await warnings(async () => {
      grid.view = { ...grid.view, page: 3, pageSize: 25 } as never;
      await grid.whenIdle();
      // The same view again, and once more: still one warning.
      grid.view = { ...grid.view, page: 3, pageSize: 25 } as never;
      await grid.whenIdle();
      grid.view = { page: 4, pageSize: 100 } as never;
      await grid.whenIdle();
    });
    expect(said).to.deep.equal([
      '[ae-grid] view.page and view.pageSize are not keys of a view and were ignored; the page is view.pagination = { page, pageSize }',
    ]);
    // Nothing of them was read.
    expect(grid.getPage()).to.deep.include({ page: 1, pageSize: 50 });
    expect(grid.view.pagination).to.equal(undefined);
    expect((grid.view as Record<string, unknown>).page).to.equal(undefined);
    expect((grid.view as Record<string, unknown>).pageSize).to.equal(undefined);
    // The key the warning names is read, without a word.
    const quiet = await warnings(async () => {
      grid.view = { ...grid.view, pagination: { page: 3, pageSize: 25 } };
      await grid.whenIdle();
    });
    expect(quiet).to.deep.equal([]);
    expect(grid.getPage()).to.deep.include({ page: 3, pageSize: 25, from: 51, to: 75 });
  });

  it('says so for either key alone, for hostile values, and while pagination is off', async () => {
    const grid = await mount({ columns: peopleColumns, data, rowId: 'id' });
    await grid.whenIdle();
    const one = await warnings(async () => {
      grid.view = { ...grid.view, page: 2 } as never;
      await grid.whenIdle();
    });
    expect(one).to.deep.equal([
      '[ae-grid] view.page is not a key of a view and was ignored; the page is view.pagination = { page, pageSize }',
    ]);
    expect(grid.getPage()).to.equal(null);
    expect(grid.rowCount).to.equal(600);
    grid.pagination = { pageSize: 20 };
    await grid.whenIdle();
    const other = await warnings(async () => {
      for (const value of ['7', -1, null, { page: 2 }, [3], '<img src=x onerror=alert(1)>']) {
        grid.view = { ...grid.view, pageSize: value } as never;
        await grid.whenIdle();
        expect(grid.getPage(), String(value)).to.deep.include({ page: 1, pageSize: 20 });
      }
    });
    expect(other).to.deep.equal([
      '[ae-grid] view.pageSize is not a key of a view and was ignored; the page is view.pagination = { page, pageSize }',
    ]);
    // A key that is there but undefined is no key.
    const none = await warnings(async () => {
      grid.view = { ...grid.view, page: undefined, pageSize: undefined } as never;
      await grid.whenIdle();
    });
    expect(none).to.deep.equal([]);
  });
});
