/**
 * The bytes of a CSV and of a workbook for a grid of some thousand rows, as a digest: how the
 * writers collect and hand over their output may change, what they write may not.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { unzipText } from './files';
import { mount } from './helpers';

const ROWS = 6000;
const TEXTS = [
  'plain',
  'with, comma',
  'with "quotes"',
  'line\nbreak',
  ' padded ',
  '=SUM(A1:A9)',
  '+1',
  '@cmd',
  'Zoë Ünïcode €',
  '日本語のテキスト',
  'emoji 😀 pair',
  'lone \ud83d high',
  '\udc00 lone low',
  '<b>markup</b> & more',
  'tab\there',
  'carriage\rreturn',
  '',
];

const columns = [
  { id: 'id', header: 'Id', type: 'number' as const, width: 90 },
  { id: 'text', header: 'Text, "quoted"', width: 200 },
  {
    id: 'amount',
    header: 'Amount',
    type: 'number' as const,
    format: { style: 'decimal' as const, minimumFractionDigits: 2, maximumFractionDigits: 2 },
  },
  // The dates are instants: their text is that of one zone, wherever the test runs.
  {
    id: 'when',
    header: 'When',
    type: 'date' as const,
    format: { kind: 'date' as const, timeZone: 'UTC' },
  },
  { id: 'flag', header: 'Flag', type: 'boolean' as const },
  { id: 'big', header: 'Big', type: 'number' as const },
  { id: 'kind', header: 'Kind' },
];

const records = (count = ROWS) =>
  Array.from({ length: count }, (_, i) => ({
    id: i,
    // Long enough, often enough, that the pieces of the file end inside every kind of text.
    text: `${TEXTS[i % TEXTS.length]}${i % 11 === 0 ? ` ${'long text '.repeat(i % 40)}` : ''}`,
    amount: i % 13 === 0 ? null : (i * 7919) / 100 - 300,
    when: i % 17 === 0 ? null : new Date(Date.UTC(2020, 0, 1 + (i % 2000), i % 24, i % 60)),
    flag: i % 3 === 0 ? null : i % 2 === 0,
    big: i % 19 === 0 ? '90071992547409931234' : i * 1e6 + 0.5,
    kind: `kind ${i % 5}`,
  }));

async function digest(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const hex = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${blob.size} ${blob.type} ${hex.slice(0, 24)}`;
}

/** A workbook carries the time it was made: every export of a test is made at one moment. */
async function atOneMoment<T>(task: () => Promise<T>): Promise<T> {
  const Real = Date;
  class Fixed extends Real {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(2026, 0, 2, 3, 4, 6);
      else super(...(args as [number]));
    }

    // The dates in the rows were made before: they are dates to `instanceof Date` all the same.
    static [Symbol.hasInstance](value: unknown): boolean {
      return value instanceof Real;
    }
  }
  globalThis.Date = Fixed as DateConstructor;
  try {
    return await task();
  } finally {
    globalThis.Date = Real;
  }
}

const sheetText = async (blob: Blob): Promise<string> =>
  (await unzipText(blob)).get('xl/worksheets/sheet1.xml') ?? '';

/** The workbook of the defaults. */
const DEFAULT_XLSX =
  '259518 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 4713f5b637c47e5e8efd3bf8';

describe('<ae-grid> export: the bytes of a file', function () {
  this.timeout(60_000);
  let grid: AeGrid;
  let grouped: AeGrid;

  before(async () => {
    grid = await mount({ columns, data: records(), rowId: 'id', locale: 'en-US' });
    grouped = await mount({
      columns: columns.map((col) => (col.id === 'amount' ? { ...col, aggregate: 'sum' } : col)),
      data: records(),
      rowId: 'id',
      locale: 'en-US',
      group: [{ column: 'kind' }],
      grandTotal: true,
    });
    grouped.expandAll();
    await grouped.whenIdle();
  });

  const CSV: Array<[string, Record<string, unknown>, string]> = [
    ['the defaults', {}, '561100 text/csv;charset=utf-8 e2259c296046fab97a805005'],
    [
      'a byte order mark and semicolons',
      { bom: true, delimiter: ';' },
      '560461 text/csv;charset=utf-8 bd0f17587d4a679194b116e0',
    ],
    [
      'tabs, formatted values, no guard',
      { delimiter: '\t', values: 'formatted', guardFormulas: false },
      '491259 text/csv;charset=utf-8 92274004563932cfe74b38ea',
    ],
    [
      'no headers, some columns, row numbers',
      { headers: false, columns: ['text', 'id'], rowNumbers: true },
      '249463 text/csv;charset=utf-8 5f1bba375e22709b62cd9167',
    ],
  ];
  for (const [name, options, expected] of CSV) {
    it(`CSV with ${name}`, async () => {
      expect(await digest(await grid.exportCsv(options))).to.equal(expected);
    });
  }

  it('CSV with group rows and totals', async () => {
    expect(await digest(await grouped.exportCsv({ groupRows: true }))).to.equal(
      '561297 text/csv;charset=utf-8 62aacbd2bf50dbdbddaa3942',
    );
  });

  const XLSX: Array<[string, Record<string, unknown>, string]> = [
    [
      'the defaults',
      {},
      '259518 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 4713f5b637c47e5e8efd3bf8',
    ],
    [
      'no compression',
      { compress: false },
      '1989982 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 9d2ea8e2fa5568823de8f06c',
    ],
    [
      'formatted values and a sheet name',
      { values: 'formatted', sheetName: 'Orders 2026' },
      '230545 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 5ca8751e2a2f3f7c2b525308',
    ],
    [
      'no headers, some columns',
      { headers: false, columns: ['text', 'when', 'big'], compress: false },
      '1203243 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet b52fefc5a8d201ee56846a00',
    ],
  ];
  for (const [name, options, expected] of XLSX) {
    it(`Excel with ${name}`, async () => {
      const blob = await atOneMoment(() => grid.exportXlsx(options));
      expect(await digest(blob)).to.equal(expected);
    });
  }

  it('Excel with group rows and totals', async () => {
    const blob = await atOneMoment(() => grouped.exportXlsx({ groupRows: true }));
    expect(await digest(blob)).to.equal(
      '236932 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet cf27fc33ea38afadf5a8819b',
    );
  });

  it('numbers at the edges of what a number can be, and records longer than any buffer', async () => {
    const edges = [
      0,
      -0,
      1,
      -1,
      0.1 + 0.2,
      1e21,
      1e-7,
      -1.5e300,
      5e-324,
      2 ** 31,
      2 ** 31 - 1,
      -(2 ** 31),
      2 ** 53,
      123456789012345680000,
      1 / 3,
      NaN,
      Infinity,
      -Infinity,
      4294967296.5,
    ];
    // Two cells of the longest text a sheet takes in a row, and one row of some megabytes.
    const long = 'long ć text '.repeat(3000);
    const huge = 'x\ud83d\ude00"'.repeat(600_000);
    const odd = await mount({
      columns: [{ id: 'n', type: 'number' as const }, { id: 'a' }, { id: 'b' }],
      data: [
        ...edges.map((n, i) => ({ n, a: i % 2 ? long : '', b: i % 3 ? long : 'short' })),
        { n: 7, a: huge, b: 'after the long one' },
        { n: 8, a: 'last', b: '' },
      ],
      locale: 'en-US',
    });
    expect(await digest(await odd.exportCsv({ bom: true }))).to.equal(
      '5019343 text/csv;charset=utf-8 2c6940fa43dc928ed75a2a5d',
    );
    expect(await digest(await atOneMoment(() => odd.exportXlsx({ compress: false })))).to.equal(
      '801244 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet f99d47143713d2858b1f6ccc',
    );
    expect(await digest(await atOneMoment(() => odd.exportXlsx()))).to.equal(
      '6863 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 430884dc5a5592c7919c25e9',
    );
    // No row and no header: the byte order mark alone, or nothing.
    odd.data = [];
    await odd.whenIdle();
    expect(await digest(await odd.exportCsv({ bom: true, headers: false }))).to.equal(
      '3 text/csv;charset=utf-8 f1945cd6c19e56b3c1c78943',
    );
    expect(await digest(await odd.exportCsv({ headers: false }))).to.equal(
      '0 text/csv;charset=utf-8 e3b0c44298fc1c149afbf4c8',
    );
  });

  it('writes the dates of the rows as date cells', async () => {
    const text = await sheetText(await atOneMoment(() => grid.exportXlsx()));
    // Row 1 has no date, row 2 has: a serial number in the date style, not an empty cell.
    expect(text).to.contain('<c r="D3" s="2"><v>43832.04236111111</v></c>');
    expect(text.slice(text.indexOf('<row r="2"'), text.indexOf('<row r="3"'))).to.not.contain(
      '"D2"',
    );
    // Sixteen rows of seventeen have one.
    expect(text.match(/<c r="D\d+" s="2"><v>\d+(\.\d+)?<\/v><\/c>/g)?.length).to.equal(
      ROWS - Math.ceil(ROWS / 17),
    );
  });

  // The writer fills its buffers again once they are written, but only for a stream that is
  // the browser's own compressor, which has read a chunk by then. Everything a page can put
  // in its place may keep a chunk and read it later: what it then reads must still be what
  // was written. `kept` counts the chunks a stand-in held on to.
  type Stand = (Real: typeof CompressionStream, kept: () => void) => typeof CompressionStream;
  /** A compressor that keeps the chunks `keeps` says, as they are, until the file is closed. */
  const late =
    (keeps: (chunk: Uint8Array) => boolean = () => true): Stand =>
    (Real, kept) =>
      class {
        readonly writable: WritableStream;
        readonly readable: ReadableStream;
        constructor(format: CompressionFormat) {
          const chunks: Uint8Array[] = [];
          const stream = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk) {
              if (keeps(chunk)) kept();
              chunks.push(keeps(chunk) ? chunk : chunk.slice());
            },
            flush(controller) {
              for (const chunk of chunks) controller.enqueue(chunk);
            },
          });
          this.writable = stream.writable;
          this.readable = stream.readable.pipeThrough(new Real(format));
        }
      } as unknown as typeof CompressionStream;
  const STANDS: Array<[string, Stand]> = [
    ['a class', late()],
    // The source text of these two reads `[native code]`, like the browser's.
    ['a bound function', (Real, kept) => late()(Real, kept).bind(null)],
    ['a proxy', (Real, kept) => new Proxy(late()(Real, kept), {})],
    // Small chunks are copied, large ones kept: a trial with a small chunk says nothing.
    ['one that copies chunks of up to 32 KiB', late((chunk) => chunk.length > 32768)],
    // What the constructor makes at one time says nothing about what it makes at another.
    [
      "one whose later streams are the browser's own",
      (Real, kept) => {
        const Late = late()(Real, kept);
        let made = 0;
        return function (format: CompressionFormat) {
          // The first is made to see that there is a compressor, the second for the sheet.
          return ++made === 2 ? new Late(format) : new Real(format);
        } as unknown as typeof CompressionStream;
      },
    ],
    // The browser's own stream, behind a way in that keeps the chunks.
    [
      "a subclass of the browser's own with another way in",
      (Real, kept) => {
        const Late = late()(Real, kept);
        return class extends Real {
          private readonly inner = new Late('deflate-raw');
          override get writable(): WritableStream {
            return this.inner.writable;
          }
          override get readable(): ReadableStream {
            return this.inner.readable;
          }
        };
      },
    ],
    [
      "the browser's own with another way in on the stream itself",
      (Real, kept) => {
        const Late = late()(Real, kept);
        return function (format: CompressionFormat) {
          const stream = new Real(format);
          const inner = new Late(format);
          Object.defineProperty(stream, 'writable', { value: inner.writable });
          Object.defineProperty(stream, 'readable', { value: inner.readable });
          return stream;
        } as unknown as typeof CompressionStream;
      },
    ],
  ];
  for (const [name, stand] of STANDS) {
    it(`Excel through a compressor that a page put in place and that reads its chunks later: ${name}`, async () => {
      const Real = window.CompressionStream;
      let kept = 0;
      window.CompressionStream = stand(Real, () => kept++);
      try {
        const blob = await atOneMoment(() => grid.exportXlsx());
        expect(kept).to.be.greaterThan(5);
        // The sheet holds what was written, row by row.
        const text = await sheetText(blob);
        expect(text.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).to.equal(
          true,
        );
        expect(text.match(/<row /g)?.length).to.equal(ROWS + 1);
        expect(text).to.contain(`<c r="A${ROWS + 1}"><v>${ROWS - 1}</v></c>`);
        // The file of the defaults, to the byte.
        expect(await digest(blob)).to.equal(DEFAULT_XLSX);
      } finally {
        window.CompressionStream = Real;
      }
    });
  }

  // The browser's own compressor, with its own ends, written to through something a page put
  // on the way: the chunks are held back until the file is closed.
  const WAYS: Array<[string, (kept: () => void) => () => void]> = [
    [
      'a writer whose write() keeps the chunks',
      (kept) => {
        const model = WritableStreamDefaultWriter.prototype;
        const { write, close } = model;
        const held = new Map<WritableStreamDefaultWriter, unknown[]>();
        model.write = function (this: WritableStreamDefaultWriter, chunk?: unknown) {
          if (!(chunk instanceof Uint8Array) || chunk.length < 1024) return write.call(this, chunk);
          held.set(this, [...(held.get(this) ?? []), chunk]);
          kept();
          return Promise.resolve();
        };
        model.close = async function (this: WritableStreamDefaultWriter) {
          for (const chunk of held.get(this) ?? []) await write.call(this, chunk);
          held.delete(this);
          return close.call(this);
        };
        return () => Object.assign(model, { write, close });
      },
    ],
    [
      'a getWriter() that hands out such a writer',
      (kept) => {
        const model = WritableStream.prototype;
        const getWriter = model.getWriter;
        model.getWriter = function (this: WritableStream) {
          const writer = getWriter.call(this);
          const held: unknown[] = [];
          return {
            write(chunk: unknown) {
              if (!(chunk instanceof Uint8Array) || chunk.length < 1024) return writer.write(chunk);
              held.push(chunk);
              kept();
              return Promise.resolve();
            },
            async close() {
              for (const chunk of held) await writer.write(chunk);
              return writer.close();
            },
            abort: (reason: unknown) => writer.abort(reason),
            releaseLock: () => writer.releaseLock(),
            closed: writer.closed,
            ready: writer.ready,
            desiredSize: 1,
          } as unknown as WritableStreamDefaultWriter;
        };
        return () => Object.assign(model, { getWriter });
      },
    ],
    [
      'a Reflect.apply() that says a chunk is written and writes it later',
      (kept) => {
        const apply = Reflect.apply;
        const held = new Map<unknown, Array<() => unknown>>();
        Reflect.apply = function (target, self, args) {
          const chunk = (args as ArrayLike<unknown>)[0];
          if (chunk instanceof Uint8Array && chunk.length >= 1024) {
            // Written, it says; the chunk goes on its way when the stream is closed.
            held.set(self, [...(held.get(self) ?? []), () => apply(target, self, args)]);
            kept();
            return Promise.resolve();
          }
          const late = held.get(self);
          if (late && (target as { name?: string }).name === 'close') {
            held.delete(self);
            return (async () => {
              for (const write of late) await write();
              return apply(target, self, args);
            })();
          }
          return apply(target, self, args);
        } as typeof Reflect.apply;
        return () => Object.assign(Reflect, { apply });
      },
    ],
  ];
  for (const [name, put] of WAYS) {
    it(`Excel through the browser's compressor behind ${name}`, async () => {
      let kept = 0;
      const restore = put(() => kept++);
      let blob: Blob;
      try {
        blob = await atOneMoment(() => grid.exportXlsx());
      } finally {
        restore();
      }
      const text = await sheetText(blob);
      expect(text.match(/<row /g)?.length).to.equal(ROWS + 1);
      expect(text).to.contain(`<c r="A${ROWS + 1}"><v>${ROWS - 1}</v></c>`);
      expect(await digest(blob)).to.equal(DEFAULT_XLSX);
      // Nothing the page put there was on the way of the bytes.
      expect(kept).to.equal(0);
    });
  }

  it('Excel leaves nothing in the page: the frame the compressor is checked with is gone', async () => {
    const seen: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) seen.push(`+${node.nodeName}`);
        for (const node of record.removedNodes) seen.push(`-${node.nodeName}`);
      }
    });
    const frames = window.length;
    // The frame is looked at once for a page: in the first export at the latest.
    await atOneMoment(() => grid.exportXlsx());
    expect(document.querySelectorAll('iframe').length).to.equal(0);
    expect(window.length).to.equal(frames);
    watch.observe(document.documentElement, { childList: true });
    await atOneMoment(() => grid.exportXlsx());
    watch.disconnect();
    expect(seen).to.deep.equal([]);
    expect(document.querySelectorAll('iframe').length).to.equal(0);
  });

  // The first stream is made to see that there is a compressor and is not written to; the
  // second is the sheet's.
  for (const failing of [2]) {
    it(`Excel through a compressor whose stream ${failing} fails: the export fails, and nothing is left unhandled`, async () => {
      const Real = window.CompressionStream;
      const unhandled: unknown[] = [];
      const hear = (event: PromiseRejectionEvent) => {
        unhandled.push(event.reason);
        event.preventDefault();
      };
      window.addEventListener('unhandledrejection', hear);
      let made = 0;
      // One of the streams it makes fails at its first chunk; the others are the browser's.
      window.CompressionStream = function (format: CompressionFormat) {
        if (++made !== failing) return new Real(format);
        const stream = new TransformStream<Uint8Array, Uint8Array>({
          transform() {
            return Promise.reject(new Error('no compression today'));
          },
        });
        return { writable: stream.writable, readable: stream.readable };
      } as unknown as typeof CompressionStream;
      const log: string[] = [];
      const heard = () => log.push('export');
      grid.addEventListener('ae-grid-export', heard);
      let error: unknown;
      let blob: Blob | undefined;
      try {
        blob = await atOneMoment(() => grid.exportXlsx());
      } catch (caught) {
        error = caught;
      }
      try {
        // Rejections that nobody handles are reported after the tasks that left them.
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(unhandled.map(String)).to.deep.equal([]);
        // A part of the workbook could not be written: there is no workbook.
        expect(blob).to.equal(undefined);
        expect(String(error)).to.equal('Error: no compression today');
        expect(log).to.deep.equal([]);
        // The next export, through streams that work, is the file of the defaults.
        expect(await digest(await atOneMoment(() => grid.exportXlsx()))).to.equal(DEFAULT_XLSX);
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(unhandled.map(String)).to.deep.equal([]);
      } finally {
        window.CompressionStream = Real;
        window.removeEventListener('unhandledrejection', hear);
        grid.removeEventListener('ae-grid-export', heard);
      }
    });
  }

  it('files of several megabytes, which are handed over in more than one part', async () => {
    const large = await mount({ columns, data: records(70_000), rowId: 'id', locale: 'en-US' });
    expect(await digest(await large.exportCsv())).to.equal(
      '6749643 text/csv;charset=utf-8 deb3e77c64b1eb9fb3e4e628',
    );
    expect(await digest(await atOneMoment(() => large.exportXlsx({ compress: false })))).to.equal(
      '23909275 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 229d87935fd65d0565f5cabe',
    );
    expect(await digest(await atOneMoment(() => large.exportXlsx()))).to.equal(
      '2990482 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 1e000f5936702e4bd05893a6',
    );
  });
});
