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
  { id: 'when', header: 'When', type: 'date' as const },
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

  // The writer fills its buffers again once they are written, but only for a compressor that
  // has read a chunk by then, as the browser's own has. These keep every chunk until the file
  // is closed: what they then read must still be what was written. The second is the first
  // behind `bind()`, whose source text reads `[native code]` like the browser's.
  for (const [name, wrap] of [
    ['a class', (late: typeof CompressionStream) => late],
    ['a bound function', (late: typeof CompressionStream) => late.bind(null)],
    [
      'a proxy',
      (late: typeof CompressionStream) => new Proxy(late, {}) as typeof CompressionStream,
    ],
  ] as const) {
    it(`Excel through a compressor that a page put in place and that reads its chunks later: ${name}`, async () => {
      const Real = window.CompressionStream;
      let kept = 0;
      const Late = class {
        readonly writable: WritableStream;
        readonly readable: ReadableStream;
        constructor(format: CompressionFormat) {
          const chunks: Uint8Array[] = [];
          const late = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk) {
              chunks.push(chunk);
              kept++;
            },
            flush(controller) {
              for (const chunk of chunks) controller.enqueue(chunk);
            },
          });
          this.writable = late.writable;
          this.readable = late.readable.pipeThrough(new Real(format));
        }
      } as unknown as typeof CompressionStream;
      window.CompressionStream = wrap(Late);
      try {
        const blob = await atOneMoment(() => grid.exportXlsx());
        expect(kept).to.be.greaterThan(5);
        // The file of the defaults, to the byte.
        expect(await digest(blob)).to.equal(DEFAULT_XLSX);
        // The sheet holds what was written, row by row.
        const text = await sheetText(blob);
        expect(text.match(/<row /g)?.length).to.equal(ROWS + 1);
        expect(text).to.contain(`<c r="A${ROWS + 1}"><v>${ROWS - 1}</v></c>`);
      } finally {
        window.CompressionStream = Real;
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
