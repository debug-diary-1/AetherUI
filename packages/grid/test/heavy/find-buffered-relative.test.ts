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

// Sentences of common words, from a seed: text in which the commonest letters are in every
// cell many times, so that a query of them rules no cell out by a letter it lacks.
const WORDS =
  'the of and to in is that it was for on are as with his they at be this from have or one had by ' +
  'not but what all were when we there can an your which their said if do will each about how up ' +
  'out them then she many some so these would other into has more her two like him see time could ' +
  'no make than first been its who now people my made over did down only way find use may water ' +
  'long little very after words called just where most know'.replace(/\s+/g, ' ');
const WORD_LIST = WORDS.split(' ');
let seed = 7;
const next = (below: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % below;
};
const SENTENCES: string[] = [];
for (let i = 0; i < 4096; i++) {
  const words: string[] = [];
  for (let k = 8 + next(8); k > 0; k--) words.push(WORD_LIST[next(WORD_LIST.length)]);
  SENTENCES.push(words.join(' '));
}
const sentence = (i: number, k: number) => `${SENTENCES[(i * 7 + k * 13) % 4096]} ${i}`;
// The same of letters stored two bytes each.
const OTHER_WORDS =
  'на не что он как это по но из у за от то все так его к да ты бы только вот мне было еще нет о меня когда даже ну'.split(
    ' ',
  );
const OTHER_SENTENCES: string[] = [];
for (let i = 0; i < 4096; i++) {
  const words: string[] = [];
  for (let k = 8 + next(8); k > 0; k--) words.push(OTHER_WORDS[next(OTHER_WORDS.length)]);
  OTHER_SENTENCES.push(words.join(' '));
}
const otherSentence = (i: number, k: number) => `${OTHER_SENTENCES[(i * 7 + k * 13) % 4096]} ${i}`;
// Characters of two units in every cell, so that half of one rules no cell out.
const FACES = ['😀', '🎉', '🚀', '\u{10428}'];
const faces = (i: number, k: number) =>
  `Order ${i} ${FACES[(i + k) % 4]} shipped to warehouse ${i % 97}, lane ${(i + k) % 13} ${FACES[i % 3]}`;

function found(
  grid: AeGrid,
  find: { query: string; columns: string[]; wholeCell?: boolean; matchCase?: boolean },
) {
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

function shape(
  name: string,
  text: (i: number, k: number) => string,
  queries: Array<string | [string, { wholeCell?: boolean; matchCase?: boolean }]>,
): void {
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

    for (const entry of queries) {
      const query = typeof entry === 'string' ? entry : entry[0];
      const options = typeof entry === 'string' ? {} : entry[1];
      it(`${JSON.stringify(query)}${typeof entry === 'string' ? '' : entry[1].wholeCell ? ' as a whole cell' : ' with its case'}: the same count, in no more time, and no long task`, async function () {
        this.timeout(300000);
        expect(grid.formulaIssues).to.deep.equal([]);
        const tasks: number[] = [];
        const observer = new PerformanceObserver((entries) => {
          for (const entry of entries.getEntries()) tasks.push(entry.duration);
        });
        const timed = async (columns: string[]) => {
          const began = performance.now();
          const detail = await found(grid, { query, columns, ...options });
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
  // A character of two units, alone and among letters, and halves of one.
  '😀',
  'order 😀 shipped',
  '\ud83d',
  'lane \ude00',
  // The whole cell: one that is none, and one of the length of many.
  ['order 12 shipped', { wholeCell: true }],
  [`${latin(1234, 0).slice(0, -1)}x`, { wholeCell: true }],
]);
shape('two bytes a character', cyrillic, [
  'ю',
  // One character of another script or block, alone; its low byte is a letter's here.
  '€',
  'ω',
  '中',
  'x',
  // Two rare letters of the cells' own script. (Their commonest letter twice takes what the
  // plain search takes, 0.9 to 1.2 of it from run to run, and is not asked here.)
  'ъэ',
  ['€', { matchCase: true }],
  ['\ud83d', { matchCase: true }],
  'нет-такого-слова',
  'складя',
  'склад 96, ряд 12, перевозчик 4',
  'а о',
  'закя',
  'ряд я',
  'на складя',
  'отправлен на ряд',
  '😀',
  'склад 😀',
  '\ud83d',
  'ряд \ude00',
]);
shape('sentences of common words', sentence, [
  // Of the commonest characters of the column, in no cell or in few.
  'e  t',
  'tt t',
  'ea e',
  ' a e ',
  'the the the',
  'to  ',
  'eee',
  'at at',
  'he of he',
  'ththe',
  'tion',
  '😀',
]);
shape('sentences of two bytes a character', otherSentence, [
  'а  т',
  'то  ',
  'на на на на',
  'о н к',
  'еее',
  'тот',
  'не что он бы бы бы',
  '😀',
]);
shape('a character of two units in every cell', faces, [
  // Another one, with the first half of those the cells have; halves; a letter with a capital.
  '🙈',
  'order 🙈',
  '🙈 shipped',
  '\ud83d',
  '\ude00',
  '\ude00 shipped',
  '\u{10400}x',
  '\u{10401}',
  'd \u{10401}',
  '😀 shipped to warehouse 96, lane 12',
]);
// Rows of one byte a character and of two in one column, the first of one byte: most of two
// (what the first row is must not decide for the others), and a third of two.
shape(
  'cells of two bytes a character but one in sixteen',
  (i, k) => (i % 16 === 0 ? latin(i, k) : cyrillic(i, k)),
  ['€', '中', 'ю', '😀', '\ud83d', ['€', { matchCase: true }], 'ъэ'],
);
shape(
  'cells of one and of two bytes a character',
  (i, k) => (i % 3 === 1 ? cyrillic(i, k) : latin(i, k)),
  ['€', '中', 'ю', 'ъэ', '😀', '\ud83d', 'x', 'склад 96, ряд 12, перевозчик 4', 'оо', 'e s'],
);
