import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridFindEventDetail } from '../../src/index';
import '../helpers';

/**
 * Find over calculated text kept in buffers against find over the same text held as data, in
 * the same run and on the same grid: reading the buffers must not cost more than reading the
 * strings. The bound is the one search relative to the other, so it holds on a slow machine as
 * on a fast one. Cells of ordinary length (tens of characters): short cells hide what a
 * comparison costs for each character.
 */

const ROWS = 300_000;
const ROUNDS = 5;
/**
 * What the buffered search may take of the plain one. Measured: 0.5 to 0.9, and 1.05 for the
 * one kind of query that gains nothing (three characters that every cell has). The rest is for
 * a noisy run; the fault this is for doubled the time.
 */
const RATIO = 1.25;
const TASK_MS = 50;

const CARRIERS = ['Northwind', 'Blue Harbour', 'Kestrel & Sons', 'Ållgott', 'Meridian'];
const latin = (i: number, k: number) =>
  `Order ${i} shipped to warehouse ${i % 97}, lane ${(i + k) % 13}, by ${CARRIERS[(i + k) % 5]} freight`;
const cyrillic = (i: number, k: number) =>
  `Заказ ${i} отправлен на склад ${i % 97}, ряд ${(i + k) % 13}, перевозчик ${(i + k) % 5}`;

function found(grid: AeGrid, find: { query: string; columns: string[] }) {
  return new Promise<AeGridFindEventDetail>((resolve) => {
    const on = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.query !== find.query || detail.searching) return;
      grid.removeEventListener('ae-grid-find', on);
      grid.find = null;
      resolve(detail);
    };
    grid.addEventListener('ae-grid-find', on);
    grid.find = find;
  });
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

function shape(name: string, text: (i: number, k: number) => string, queries: string[]): void {
  describe(`find over buffered text against the same text as data: ${name}`, () => {
    let grid: AeGrid;
    const PLAIN = ['p0', 'p1', 'p2', 'p3'];
    const CALCULATED = ['c0', 'c1', 'c2', 'c3'];
    before(async function () {
      this.timeout(300000);
      grid = document.createElement('ae-grid') as AeGrid;
      grid.setAttribute('aria-label', 'Test grid');
      grid.style.cssText = 'width:900px;height:300px';
      document.body.append(grid);
      const columns: AeGridColumn[] = [];
      const data: Record<string, string[]> = {};
      for (let k = 0; k < 4; k++) {
        columns.push({ id: `p${k}`, width: 100 });
        const rows: string[] = [];
        for (let i = 0; i < ROWS; i++) rows.push(text(i, k));
        data[`p${k}`] = rows;
      }
      for (let k = 0; k < 4; k++) {
        columns.push({ id: `c${k}`, type: 'text', formula: `CONCAT([p${k}], "")`, width: 100 });
      }
      grid.columns = columns;
      grid.data = { columns: data, rowCount: ROWS } as never;
      await grid.whenIdle();
    });
    after(() => grid.remove());

    for (const query of queries) {
      it(`${JSON.stringify(query)}: the same count, in no more time, and no long task`, async function () {
        this.timeout(300000);
        expect(grid.formulaIssues).to.deep.equal([]);
        const tasks: number[] = [];
        const observer = new PerformanceObserver((entries) => {
          for (const entry of entries.getEntries()) tasks.push(entry.duration);
        });
        const timed = async (columns: string[]) => {
          const began = performance.now();
          const detail = await found(grid, { query, columns });
          return { ms: performance.now() - began, count: detail.matchCount };
        };
        // Once each before the clock counts: the first search of a column makes things ready.
        const counts = [(await timed(CALCULATED)).count, (await timed(PLAIN)).count];
        const buffered: number[] = [];
        const plain: number[] = [];
        for (let round = 0; round < ROUNDS; round++) {
          plain.push((await timed(PLAIN)).ms);
          observer.observe({ entryTypes: ['longtask'] });
          buffered.push((await timed(CALCULATED)).ms);
          await new Promise((resolve) => setTimeout(resolve, 50));
          observer.disconnect();
        }
        const task = Math.round(Math.max(0, ...tasks));
        console.log(
          `[find relative] ${name}, ${JSON.stringify(query)}: buffered ${Math.round(median(buffered))} ms, plain ${Math.round(median(plain))} ms (${counts[0]} matches), longest task ${task} ms`,
        );
        expect(counts[0]).to.equal(counts[1]);
        expect(task).to.be.lessThan(TASK_MS);
        expect(median(buffered)).to.be.lessThan(median(plain) * RATIO);
      });
    }
  });
}

// Queries that no cell or few cells match: one that most cells match stops at 10,000 matches
// after a few thousand rows, in a few milliseconds either way.
shape('one byte a character', latin, [
  // A character no cell has, alone and in a query.
  'x',
  'zzzz-not-there',
  'orderx',
  // A word few cells have.
  'warehouse 96, lane 12, by Kestrel',
  // Of characters that are in every cell, and in none in this order: three, four and more.
  'e s',
  'wars',
  'wares',
  'lane w',
  'ordered',
  'shipped o',
  'ed to warehouse to',
]);
shape('two bytes a character', cyrillic, [
  'ю',
  'нет-такого-слова',
  'складя',
  'склад 96, ряд 12, перевозчик 4',
  'а о',
  'закя',
  'ряд я',
  'на складя',
  'отправлен на ряд',
]);
