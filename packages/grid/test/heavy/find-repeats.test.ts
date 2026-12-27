import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridFindEventDetail } from '../../src/index';
import '../helpers';

/**
 * Find over calculated text kept in buffers, for the query that costs a comparison the most: a
 * character many times and then another, in cells that hold the first character many more
 * times. Every position of a cell begins a match that fails at its end, so a comparison that
 * starts over at each position does a million steps a cell, and the page stops between two
 * looks at the clock. The count must be the plain one, and the page must stay in frames.
 */

const ROWS = 60_000;
const LENGTH = 2000;
const BOUND_MS = 100;

function texts(
  unit: string,
  other: string,
  inside: boolean,
): { rows: string[]; query: string; expected: number } {
  // `inside`: every cell has the other character too, at its end, and the query has it in its
  // middle, so no cell is ruled out by a character it lacks and every position compares far.
  const usual = inside ? `${unit.repeat(LENGTH - 1)}${other}` : unit.repeat(LENGTH);
  const hit = `${unit.repeat(1200)}${other}${unit.repeat(LENGTH - 1201)}`;
  const query = inside
    ? `${unit.repeat(500)}${other}${unit.repeat(499)}`
    : `${unit.repeat(999)}${other}`;
  const rows: string[] = [];
  let expected = 0;
  for (let i = 0; i < ROWS; i++) {
    const text = i % 997 === 5 ? hit : usual;
    rows.push(text);
    if (text.includes(query)) expected++;
  }
  return { rows, query, expected };
}

function watch() {
  const tasks: number[] = [];
  const observer = new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) tasks.push(entry.duration);
  });
  observer.observe({ entryTypes: ['longtask'] });
  let gap = 0;
  let last = performance.now();
  const interval = setInterval(() => {
    const now = performance.now();
    gap = Math.max(gap, now - last);
    last = now;
  }, 5);
  return async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    clearInterval(interval);
    observer.disconnect();
    return { task: Math.round(Math.max(0, ...tasks)), timer: Math.round(gap) };
  };
}

function found(grid: AeGrid, find: object & { query: string }): Promise<AeGridFindEventDetail> {
  return new Promise((resolve) => {
    const on = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.query !== find.query || detail.searching) return;
      grid.removeEventListener('ae-grid-find', on);
      grid.find = null;
      resolve(detail);
    };
    grid.addEventListener('ae-grid-find', on);
    grid.find = find as never;
  });
}

describe('find: a query of one character many times over cells of that character', () => {
  for (const [name, unit, other, inside] of [
    ['text of one byte a character', 'a', 'b', false],
    ['text of two bytes a character', 'я', 'ж', false],
    ['one byte, the other character in every cell and inside the query', 'a', 'b', true],
    ['two bytes, the other character in every cell and inside the query', 'я', 'ж', true],
  ] as const) {
    for (const matchCase of [false, true]) {
      it(`${name}${matchCase ? ', case matched' : ''}: the plain count, and no task or late timer of ${BOUND_MS} ms`, async function () {
        this.timeout(300000);
        const { rows, query, expected } = texts(unit, other, inside);
        const grid = document.createElement('ae-grid') as AeGrid;
        grid.setAttribute('aria-label', 'Test grid');
        grid.style.cssText = 'width:600px;height:300px';
        document.body.append(grid);
        try {
          const columns: AeGridColumn[] = [
            { id: 't', width: 100 },
            { id: 'calc', type: 'text', formula: 'CONCAT([t], "")', width: 100 },
          ];
          grid.columns = columns;
          grid.data = { columns: { t: rows }, rowCount: ROWS } as never;
          await grid.whenIdle();
          expect(grid.formulaIssues).to.deep.equal([]);
          const stop = watch();
          const began = performance.now();
          const detail = await found(grid, { query, matchCase, columns: ['calc'] });
          const took = Math.round(performance.now() - began);
          const seen = await stop();
          console.log(
            `[find repeats] ${name}${matchCase ? ', case matched' : ''}: ${detail.matchCount} matches in ${took} ms, longest task ${seen.task} ms, timer gap ${seen.timer} ms`,
          );
          expect(expected).to.equal(Math.ceil((ROWS - 5) / 997));
          expect(detail.matchCount).to.equal(expected);
          expect(seen.task).to.be.lessThan(BOUND_MS);
          expect(seen.timer).to.be.lessThan(BOUND_MS);
        } finally {
          grid.remove();
        }
      });
    }
  }
});
