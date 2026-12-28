/**
 * Many exports in one page. The bytes of a file are kept by the browser, outside the memory the
 * page's garbage collector looks at, and are given back when the collector finds the file
 * unused: a page that exports again and again has to see its earlier files collected, or the
 * browser runs out of room for the next one.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount } from './helpers';

const TEXT = Array.from(
  { length: 250 },
  () => 'Sixteen thousand characters of plain text in every cell of a row.',
).join(' ');
const ROWS = 13_000;
const TIMES = 14;
const HELD = 8;

async function sha(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const FORMATS = ['csv', 'xlsx', 'pdf'] as const;

const run = (grid: AeGrid, format: (typeof FORMATS)[number], options = {}): Promise<Blob> =>
  format === 'csv'
    ? grid.exportCsv(options)
    : format === 'xlsx'
      ? grid.exportXlsx(options)
      : grid.exportPdf(options);

const small = () =>
  mount({
    columns: [{ id: 'id', type: 'number' as const }, { id: 'name' }],
    data: Array.from({ length: 30 }, (_, id) => ({ id, name: `Name ${id}` })),
    rowId: 'id',
  });

/** The names of the files the page was asked to save; nothing is saved. */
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

describe('export: many files from one page', () => {
  it('writes the fourteenth file of 200 MB as it wrote the first', async function () {
    this.timeout(170_000);
    const grid = await mount({
      columns: [{ id: 'text', header: 'Text' }],
      data: Array.from({ length: ROWS }, () => ({ text: TEXT })),
    });
    // A page that holds a lot, as one with a million rows does, is collected rarely: the
    // collector waits until a share of what is held has been added.
    const held = Array.from({ length: HELD }, () =>
      Array.from<number>({ length: 4_000_000 }).fill(0),
    );
    let size = 0;
    let total = 0;
    let last: Blob | null = null;
    for (let round = 0; round < TIMES; round++) {
      // Nothing is read of the files in between, and nothing keeps them.
      last = await grid.exportCsv();
      if (round === 0) size = last.size;
      expect(last.size, `file ${round + 1}`).to.equal(size);
      total += last.size;
    }
    // More than any browser keeps for a page in memory at once.
    expect(total).to.be.greaterThan(2.75 * 1024 ** 3);
    // The same file, made without the grid.
    const line = `${TEXT}\r\n`;
    const expected = new Blob(['Text\r\n', ...Array.from({ length: ROWS }, () => line)]);
    expect(size).to.equal(expected.size);
    expect(await sha(last as Blob)).to.equal(await sha(expected));
    expect(held.length).to.equal(HELD);
  });

  for (const format of FORMATS) {
    it(`fails a ${format} export whose file the browser could not keep`, async () => {
      const grid = await small();
      const log: string[] = [];
      grid.addEventListener('ae-grid-export-start', () => log.push('start'));
      grid.addEventListener('ae-grid-export', () => log.push('export'));
      const files = downloads();
      // A browser without room for a file still makes the Blob, with its size: reading fails.
      const read = Blob.prototype.arrayBuffer;
      let reads = 0;
      Blob.prototype.arrayBuffer = function () {
        reads++;
        return Promise.reject(new DOMException('The file could not be read', 'NotReadableError'));
      };
      let error: unknown;
      let file: Blob | undefined;
      try {
        file = await run(grid, format, { downloadFileName: 'rows' });
      } catch (caught) {
        error = caught;
      } finally {
        Blob.prototype.arrayBuffer = read;
        files.restore();
      }
      expect(file).to.equal(undefined);
      expect((error as Error).message).to.match(
        /^\[ae-grid\] the browser could not keep the exported file of \d+ bytes: it has no room left for it$/,
      );
      expect(reads).to.equal(1);
      expect(log).to.deep.equal(['start']);
      expect(files.saved).to.deep.equal([]);
      // The next one, which the browser keeps, is a file as ever.
      const next = await run(grid, format);
      expect(next.size).to.be.greaterThan(0);
      expect(log).to.deep.equal(['start', 'start', 'export']);
    });
  }

  it('reads one byte of a file before it is reported, and nothing of an empty one', async () => {
    const grid = await small();
    const read = Blob.prototype.arrayBuffer;
    const sizes: number[] = [];
    Blob.prototype.arrayBuffer = function (this: Blob) {
      sizes.push(this.size);
      return read.call(this);
    };
    try {
      const file = await grid.exportCsv();
      expect(file.size).to.be.greaterThan(100);
      grid.data = [];
      await grid.whenIdle();
      expect((await grid.exportCsv({ headers: false })).size).to.equal(0);
    } finally {
      Blob.prototype.arrayBuffer = read;
    }
    expect(sizes).to.deep.equal([1]);
  });

  it('lets go of the address of a saved file when the next file is saved', async () => {
    const grid = await small();
    const files = downloads();
    const create = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    const now = performance.now;
    const made: string[] = [];
    const gone: string[] = [];
    let ahead = 0;
    URL.createObjectURL = (source: Blob | MediaSource) => {
      const url = create.call(URL, source);
      made.push(url);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      gone.push(url);
      revoke.call(URL, url);
    };
    performance.now = () => now.call(performance) + ahead;
    try {
      await grid.exportCsv({ downloadFileName: 'first' });
      await grid.exportXlsx({ downloadFileName: 'second' });
      // Two files at once: the browser may not have read the first address yet.
      expect(made.length).to.equal(2);
      expect(gone).to.deep.equal([]);
      ahead += 2500;
      await grid.exportCsv({ downloadFileName: 'third' });
      expect(made.length).to.equal(3);
      expect(gone).to.deep.equal(made.slice(0, 2));
      // A file that is not saved leaves the address of the last one alone.
      ahead += 2500;
      await grid.exportCsv();
      expect(gone).to.deep.equal(made.slice(0, 2));
      ahead += 2500;
      await grid.exportPdf({ downloadFileName: 'fourth' });
      expect(gone).to.deep.equal(made.slice(0, 3));
      expect(files.saved).to.deep.equal(['first.csv', 'second.xlsx', 'third.csv', 'fourth.pdf']);
    } finally {
      URL.createObjectURL = create;
      URL.revokeObjectURL = revoke;
      performance.now = now;
      files.restore();
    }
  });
});
