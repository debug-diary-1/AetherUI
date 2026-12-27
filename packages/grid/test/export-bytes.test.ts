/**
 * The bytes of a CSV and of a workbook for a grid of some thousand rows, as a digest: how the
 * writers collect and hand over their output may change, what they write may not.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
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
  }
  globalThis.Date = Fixed as DateConstructor;
  try {
    return await task();
  } finally {
    globalThis.Date = Real;
  }
}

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
      '208780 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet b022c66f1526cb571aed2de8',
    ],
    [
      'no compression',
      { compress: false },
      '1729195 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 91e074a4023b9f71e64290bb',
    ],
    [
      'formatted values and a sheet name',
      { values: 'formatted', sheetName: 'Orders 2026' },
      '193972 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 29d7cdc68c22488e274cf1e2',
    ],
    [
      'no headers, some columns',
      { headers: false, columns: ['text', 'when', 'big'], compress: false },
      '942459 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 6f21a7d32c37d64d7d55bd5b',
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
      '203712 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet a3a1e7aba8464e9a022a2063',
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

  it('Excel through a compressor that a page put in place and that reads its chunks later', async () => {
    // The writer fills its buffers again once they are written, but only for the browser's own
    // compressor, which deflates a chunk when it is written. This one keeps every chunk until
    // the file is closed: what it then reads must still be what was written.
    const Real = window.CompressionStream;
    let kept = 0;
    window.CompressionStream = class {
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
    try {
      const blob = await atOneMoment(() => grid.exportXlsx());
      expect(kept).to.be.greaterThan(5);
      // The file of the defaults, to the byte.
      expect(await digest(blob)).to.equal(
        '208780 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet b022c66f1526cb571aed2de8',
      );
    } finally {
      window.CompressionStream = Real;
    }
  });

  it('files of several megabytes, which are handed over in more than one part', async () => {
    const large = await mount({ columns, data: records(70_000), rowId: 'id', locale: 'en-US' });
    expect(await digest(await large.exportCsv())).to.equal(
      '6749643 text/csv;charset=utf-8 deb3e77c64b1eb9fb3e4e628',
    );
    expect(await digest(await atOneMoment(() => large.exportXlsx({ compress: false })))).to.equal(
      '20799140 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet 13cc47e3e110362ab1db9a1e',
    );
    expect(await digest(await atOneMoment(() => large.exportXlsx()))).to.equal(
      '2424818 application/vnd.openxmlformats-officedocument.spreadsheetml.sheet c4811770861ada78ccee689c',
    );
  });
});
