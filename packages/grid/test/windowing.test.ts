import { expect } from '@open-wc/testing';
import {
  cell,
  cells,
  columnar,
  headerCells,
  mount,
  root,
  rows,
  scrollTo,
  texts,
  viewport,
  visibleRows,
} from './helpers';

const lastVisible = (grid: Parameters<typeof visibleRows>[0]) => {
  const visible = visibleRows(grid);
  return visible[visible.length - 1];
};

describe('ae-grid windowing', () => {
  it('keeps the DOM bounded for 100,000 rows of row objects', async () => {
    const data = Array.from({ length: 100_000 }, (_, i) => ({ id: i, label: `row ${i}` }));
    const grid = await mount({ columns: [{ id: 'id', type: 'number' }, { id: 'label' }], data });
    expect(rows(grid).length).to.be.lessThan(40);
    await scrollTo(grid, 32 * 50_000);
    expect(rows(grid).length).to.be.lessThan(40);
    expect(texts(visibleRows(grid)[0])).to.deep.equal(['50000', 'row 50000']);
    expect(root(grid).querySelectorAll('[role="gridcell"]').length).to.be.lessThan(100);
  });

  it('keeps the DOM bounded for one million rows and reaches the last row', async () => {
    const grid = await mount(columnar(1_000_000));
    expect(grid.rowCount).to.equal(1_000_000);
    expect(grid.getAttribute('aria-rowcount')).to.equal('1000001');
    expect(rows(grid).length).to.be.lessThan(40);
    expect(texts(rows(grid)[0])[0]).to.equal('0');

    await scrollTo(grid, viewport(grid).scrollHeight);
    expect(rows(grid).length).to.be.lessThan(40);
    expect(texts(lastVisible(grid))[0]).to.equal('999999');
    expect(lastVisible(grid).getAttribute('aria-rowindex')).to.equal('1000001');
  });

  it('scales scrolling so ten million rows stay reachable and precise', async () => {
    const grid = await mount(columnar(10_000_000, 2));
    const el = viewport(grid);
    // The scrollable body stays far below the browser's element height limit.
    expect(el.scrollHeight).to.be.lessThan(9_000_000);

    await scrollTo(grid, el.scrollHeight);
    expect(texts(lastVisible(grid))[0]).to.equal('9999999');

    // A jump to the middle lands near the middle row.
    await scrollTo(grid, Math.round((el.scrollHeight - el.clientHeight) / 2));
    const middle = Number(texts(visibleRows(grid)[0])[0]);
    expect(middle).to.be.within(4_990_000, 5_010_000);

    // A wheel notch (one row) moves exactly one row, not a scaled jump.
    const before = visibleRows(grid)[0].getBoundingClientRect().top;
    const firstBefore = Number(visibleRows(grid)[0].getAttribute('aria-rowindex'));
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 32, bubbles: true }));
    await scrollTo(grid, el.scrollTop + 32);
    const same = root(grid).querySelector(`[role="row"][aria-rowindex="${firstBefore}"]`);
    expect(Math.round(before - (same as HTMLElement).getBoundingClientRect().top)).to.equal(32);

    // scrollToRow addresses rows exactly.
    grid.scrollToRow(7_654_321);
    await grid.whenIdle();
    expect(visibleRows(grid).map((r) => texts(r)[0])).to.include('7654321');

    await scrollTo(grid, 0);
    expect(texts(visibleRows(grid)[0])[0]).to.equal('0');
  });

  describe('a page that assigns scrollTop itself', () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    /** Assign positions one per animation frame, as a scripted sweep does. Nothing else is called. */
    async function sweep(el: HTMLElement, positions: number[]): Promise<void> {
      for (const top of positions) {
        await frame();
        el.scrollTop = top;
      }
      // Longer than any timer the grid might use to move the position on its own.
      await pause(450);
    }

    /** Eased steps from `from` to `to`: big jumps first, then steps smaller than the viewport. */
    function eased(from: number, to: number): number[] {
      const out: number[] = [];
      for (let k = 1; k <= 12; k++) out.push(Math.round(from + (to - from) * (1 - 0.5 ** k)));
      out.push(to + (to > from ? -150 : 150), to + (to > from ? -40 : 40), to);
      return out;
    }

    for (const count of [1_000_000, 10_000_000]) {
      it(`shows the last and the first row after sweeping ${count} rows to the ends`, async () => {
        const grid = await mount(columnar(count, 2));
        const el = grid.scrollElement as HTMLElement;
        const max = el.scrollHeight - el.clientHeight;

        await sweep(el, eased(0, max));
        expect(el.scrollTop, 'the grid left the position alone').to.equal(max);
        const last = lastVisible(grid);
        expect(texts(last)[0]).to.equal(String(count - 1));
        // The last row is fully visible: it ends at the bottom edge of the viewport.
        const bottom = el.getBoundingClientRect().top + el.clientHeight;
        expect(Math.round(last.getBoundingClientRect().bottom)).to.equal(Math.round(bottom));

        // Assigning more than the maximum, as `scrollTop = scrollHeight` does, is the same.
        await sweep(el, [max - 5000, el.scrollHeight]);
        expect(el.scrollTop).to.equal(max);
        expect(texts(lastVisible(grid))[0]).to.equal(String(count - 1));

        await sweep(el, eased(max, 0));
        expect(el.scrollTop).to.equal(0);
        expect(texts(visibleRows(grid)[0])[0]).to.equal('0');
        expect(visibleRows(grid)[0].getBoundingClientRect().top).to.equal(
          el.getBoundingClientRect().top + 36,
        );
      });
    }

    it('maps a position in between to the proportional row of one million rows', async () => {
      const grid = await mount(columnar(1_000_000, 2));
      const el = grid.scrollElement as HTMLElement;
      const max = el.scrollHeight - el.clientHeight;
      for (const share of [0.5, 0.25, 0.9, 0.001, 0.999]) {
        const target = Math.round(max * share);
        // Arrive in small steps, the way the end of a sweep does.
        await sweep(el, [target - 9000, target - 300, target - 100, target]);
        expect(el.scrollTop).to.equal(target);
        const first = Number(texts(visibleRows(grid)[0])[0]);
        const expected = (target / max) * (1_000_000 - el.clientHeight / 32);
        expect(first).to.be.within(Math.floor(expected) - 5, Math.ceil(expected) + 5);
      }
    });

    it('paints the rows of a position assigned in an animation frame within that frame', async () => {
      const grid = await mount(columnar(1_000_000, 2));
      const el = grid.scrollElement as HTMLElement;
      const stale: number[] = [];
      let top = 0;
      for (let step = 0; step < 12; step++) {
        await frame();
        top += 40_000;
        el.scrollTop = top;
        // A task queued here runs after this frame was produced and before the next one starts.
        await new Promise<void>((resolve) => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => resolve();
          channel.port2.postMessage(0);
        });
        const expected = Math.floor((top / (el.scrollHeight - el.clientHeight)) * 999_988);
        const shown = visibleRows(grid).map((r) => Number(texts(r)[0]));
        if (step > 0 && !shown.some((value) => Math.abs(value - expected) < 20)) stale.push(step);
      }
      expect(stale, 'frames that showed rows of an earlier position').to.deep.equal([]);
    });

    it('keeps wheel scrolling pixel-exact after the page positioned the grid', async () => {
      const grid = await mount(columnar(1_000_000, 2));
      const el = grid.scrollElement as HTMLElement;
      await sweep(el, [4_000_000]);
      const first = visibleRows(grid)[0];
      const index = first.getAttribute('aria-rowindex');
      const before = first.getBoundingClientRect().top;
      for (let notch = 0; notch < 3; notch++) {
        el.dispatchEvent(new WheelEvent('wheel', { deltaY: 32, bubbles: true }));
        el.scrollTop += 32;
        await frame();
        await frame();
      }
      const same = root(grid).querySelector(
        `[role="row"][aria-rowindex="${index}"]`,
      ) as HTMLElement;
      expect(Math.round(before - same.getBoundingClientRect().top)).to.equal(96);
      expect(el.scrollTop).to.equal(4_000_096);

      // Once the gesture is over the scrollbar is made truthful again (96 px of rows are 24 px
      // of the scaled track) without moving the rows.
      const settled = same.getBoundingClientRect().top;
      await pause(700);
      expect(el.scrollTop).to.be.within(4_000_022, 4_000_026);
      const after = root(grid).querySelector(`[role="row"][aria-rowindex="${index}"]`);
      expect((after as HTMLElement).getBoundingClientRect().top).to.be.closeTo(settled, 0.5);
    });
  });

  it('renders only the visible columns of a 400-column grid', async () => {
    const { data, columns } = columnar(2000, 400);
    const grid = await mount({ data, columns });
    expect(grid.getAttribute('aria-colcount')).to.equal('400');
    expect(cells(rows(grid)[0]).length).to.be.lessThan(16);
    expect(headerCells(grid).length).to.be.lessThan(16);

    await scrollTo(grid, 0, 120 * 300);
    const first = rows(grid)[0];
    expect(cells(first).length).to.be.lessThan(16);
    const indices = cells(first).map((c) => Number(c.getAttribute('aria-colindex')));
    expect(indices).to.include(301);
    expect(indices).to.not.include(1);
    expect(cell(grid, -1, 301)?.textContent).to.equal('C300');
    expect(cell(grid, 0, 301)?.textContent).to.equal(
      String((data.columns.c300 as Float64Array)[0]),
    );

    grid.scrollToColumn('c399');
    await grid.whenIdle();
    const box = viewport(grid).getBoundingClientRect();
    const last = cell(grid, 0, 400) as HTMLElement;
    expect(last.getBoundingClientRect().right).to.be.at.most(box.right + 1);
  });

  it('keeps pinned columns at the edges while the rest scrolls', async () => {
    const { data, columns } = columnar(500, 30);
    const defs = columns.map((col, i) =>
      i === 0
        ? { ...col, pin: 'left' as const }
        : i === 29
          ? { ...col, pin: 'right' as const }
          : col,
    );
    const grid = await mount({ data, columns: defs });
    const box = () => viewport(grid).getBoundingClientRect();
    const left = () => cell(grid, 0, 1) as HTMLElement;
    const right = () => cell(grid, 0, 30) as HTMLElement;
    expect(left().textContent).to.equal('0');
    expect(Math.round(left().getBoundingClientRect().left)).to.equal(Math.round(box().left));
    expect(right()).to.not.equal(null);
    const rightEdge = box().left + viewport(grid).clientWidth;
    expect(Math.round(right().getBoundingClientRect().right)).to.equal(Math.round(rightEdge));

    await scrollTo(grid, 320, 1500);
    const pinnedLeft = cell(grid, 10, 1) as HTMLElement;
    const pinnedRight = cell(grid, 10, 30) as HTMLElement;
    expect(Math.round(pinnedLeft.getBoundingClientRect().left)).to.equal(Math.round(box().left));
    expect(Math.round(pinnedRight.getBoundingClientRect().right)).to.equal(Math.round(rightEdge));
    // Unpinned cells pass underneath the pinned ones.
    expect(cell(grid, 10, 2)).to.equal(null);
    const headerLeft = cell(grid, -1, 1) as HTMLElement;
    expect(Math.round(headerLeft.getBoundingClientRect().left)).to.equal(Math.round(box().left));
    // The header stays at the top while rows scroll underneath.
    expect(Math.round(headerLeft.getBoundingClientRect().top)).to.equal(Math.round(box().top));
    expect(pinnedLeft.textContent).to.equal('10');
    expect(Math.round(pinnedLeft.getBoundingClientRect().top)).to.equal(Math.round(box().top + 36));
  });

  it('follows row-height and resizes with its container', async () => {
    const grid = await mount(columnar(1000));
    const count = rows(grid).length;
    grid.rowHeight = 64;
    await grid.whenIdle();
    expect(rows(grid).length).to.be.lessThan(count);
    expect(rows(grid)[1].getBoundingClientRect().height).to.equal(64);
    grid.style.height = '800px';
    await new Promise((resolve) => setTimeout(resolve, 100));
    await grid.whenIdle();
    expect(visibleRows(grid).length).to.be.greaterThan(10);
    grid.rowHeight = 1e9;
    expect(grid.rowHeight).to.equal(400);
  });
});
