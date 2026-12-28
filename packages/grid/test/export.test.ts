import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridExportEventDetail } from '../src/index';
import { columnar, mount, nextEvent, people } from './helpers';

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

const columns = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140 },
  {
    id: 'amount',
    header: 'Amount',
    type: 'number' as const,
    format: { kind: 'currency' as const, currency: 'USD' },
  },
  {
    id: 'joined',
    header: 'Joined',
    type: 'date' as const,
    format: { kind: 'date' as const, dateStyle: 'medium' as const, timeZone: 'UTC' },
  },
  {
    id: 'active',
    header: 'Active',
    type: 'boolean' as const,
    format: { kind: 'boolean' as const, trueText: 'Yes', falseText: 'No' },
  },
  { id: 'city', header: 'City', width: 110 },
];

/** Reference CSV field: quoted when RFC 4180 requires it. */
const field = (text: string, delimiter = ',') =>
  text.includes(delimiter) || /["\r\n]|^ | $/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;

/** Reference raw text of a value. */
const rawText = (value: unknown) => (value === null || value === undefined ? '' : String(value));

/** Reference CSV of view rows `start`..`end` for the given column ids. */
function referenceCsv(
  grid: AeGrid,
  ids: string[],
  headers: string[] | null,
  start = 0,
  end = grid.rowCount - 1,
) {
  const lines: string[] = [];
  if (headers) lines.push(headers.map((header) => field(header)).join(','));
  for (let r = start; r <= end; r++) {
    const data = grid.getRow(r)?.data as Record<string, unknown>;
    lines.push(ids.map((id) => field(rawText(data[id]))).join(','));
  }
  return lines.map((line) => `${line}\r\n`).join('');
}

// ---------------------------------------------------------------- reading a ZIP back

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crcUpdate(state: number, bytes: Uint8Array): number {
  let c = state;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return c;
}

const crcOf = (bytes: Uint8Array) => (crcUpdate(0xffffffff, bytes) ^ 0xffffffff) >>> 0;

interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  size: number;
  packed: Blob;
}

/** Read the central directory and check every local header against it. */
async function zipEntries(blob: Blob): Promise<ZipEntry[]> {
  const tail = new DataView(await blob.slice(blob.size - 22).arrayBuffer());
  expect(tail.getUint32(0, true), 'end of central directory').to.equal(0x06054b50);
  const count = tail.getUint16(10, true);
  expect(tail.getUint16(8, true)).to.equal(count);
  const dirSize = tail.getUint32(12, true);
  const dirStart = tail.getUint32(16, true);
  expect(dirStart + dirSize, 'directory ends where the end record starts').to.equal(blob.size - 22);
  const dir = new DataView(await blob.slice(dirStart, dirStart + dirSize).arrayBuffer());
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    expect(dir.getUint32(p, true), 'central header').to.equal(0x02014b50);
    const flags = dir.getUint16(p + 8, true);
    expect(flags & 8, 'no data descriptor').to.equal(0);
    const method = dir.getUint16(p + 10, true);
    const crc = dir.getUint32(p + 16, true);
    const packedSize = dir.getUint32(p + 20, true);
    const size = dir.getUint32(p + 24, true);
    const nameLength = dir.getUint16(p + 28, true);
    const offset = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    const local = new DataView(await blob.slice(offset, offset + 30 + nameLength).arrayBuffer());
    expect(local.getUint32(0, true), `local header of ${name}`).to.equal(0x04034b50);
    expect(local.getUint16(8, true)).to.equal(method);
    expect(local.getUint32(14, true)).to.equal(crc);
    expect(local.getUint32(18, true)).to.equal(packedSize);
    expect(local.getUint32(22, true)).to.equal(size);
    expect(local.getUint16(26, true)).to.equal(nameLength);
    expect(local.getUint16(28, true)).to.equal(0);
    const dataStart = offset + 30 + nameLength;
    entries.push({
      name,
      method,
      crc,
      size,
      packed: blob.slice(dataStart, dataStart + packedSize),
    });
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  expect(p).to.equal(dirSize);
  return entries;
}

const inflated = (entry: ZipEntry): ReadableStream<Uint8Array> =>
  entry.method === 0
    ? (entry.packed.stream() as ReadableStream<Uint8Array>)
    : (entry.packed
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw')) as ReadableStream<Uint8Array>);

/** Unpack a (small) archive completely, verifying sizes and checksums. */
async function unzip(blob: Blob): Promise<Map<string, { text: string; method: number }>> {
  const files = new Map<string, { text: string; method: number }>();
  for (const entry of await zipEntries(blob)) {
    const bytes = new Uint8Array(await new Response(inflated(entry)).arrayBuffer());
    expect(bytes.length, `${entry.name} size`).to.equal(entry.size);
    expect(crcOf(bytes), `${entry.name} checksum`).to.equal(entry.crc);
    files.set(entry.name, { text: new TextDecoder().decode(bytes), method: entry.method });
  }
  return files;
}

function xml(text: string): XMLDocument {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  expect(doc.querySelector('parsererror'), text.slice(0, 200)).to.equal(null);
  return doc;
}

interface SheetCell {
  type: string | null;
  style: number;
  value: string | null;
}

/** Cells of the worksheet by reference ("B2"), and the number format code of each style. */
async function readWorkbook(blob: Blob) {
  const files = await unzip(blob);
  const sheet = xml((files.get('xl/worksheets/sheet1.xml') as { text: string }).text);
  const cells = new Map<string, SheetCell>();
  for (const c of sheet.querySelectorAll('sheetData > row > c')) {
    const inline = c.querySelector('is > t');
    cells.set(c.getAttribute('r') as string, {
      type: c.getAttribute('t'),
      style: Number(c.getAttribute('s') ?? 0),
      value: inline ? inline.textContent : (c.querySelector('v')?.textContent ?? null),
    });
  }
  const styles = xml((files.get('xl/styles.xml') as { text: string }).text);
  const codes = new Map<string, string>();
  for (const fmt of styles.querySelectorAll('numFmt')) {
    codes.set(fmt.getAttribute('numFmtId') as string, fmt.getAttribute('formatCode') as string);
  }
  const xfs = [...styles.querySelectorAll('cellXfs > xf')];
  const format = (style: number) =>
    codes.get(xfs[style].getAttribute('numFmtId') as string) ?? 'General';
  const bold = (style: number) =>
    styles
      .querySelectorAll('fonts > font')
      [Number(xfs[style].getAttribute('fontId'))].querySelector('b') !== null;
  return {
    files,
    sheet,
    cells,
    format,
    bold,
    rows: sheet.querySelectorAll('sheetData > row').length,
  };
}

const serial = (iso: string) => Date.parse(iso) / 86400000 + 25569;

describe('ae-grid export: CSV', () => {
  it('writes the current view: filtered and sorted rows, visible columns in order, headers', async () => {
    const grid = await mount({ columns, data: people(120), rowId: 'id', locale: 'en-US' });
    grid.view = {
      sort: [
        { column: 'city', direction: 'asc' },
        { column: 'amount', direction: 'desc' },
      ],
      filters: { active: { kind: 'set', values: [true, null] } },
      columnOrder: ['name', 'id', 'amount', 'joined', 'active', 'city'],
      hidden: ['joined'],
      pinned: { left: ['city'] },
    };
    // Not awaited: the export itself waits for the view.
    const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
    const blob = await grid.exportCsv();
    expect(blob).to.be.instanceOf(Blob);
    expect(blob.type).to.equal('text/csv;charset=utf-8');
    expect(grid.rowCount).to.be.greaterThan(20).and.lessThan(120);
    const expected = referenceCsv(
      grid,
      ['city', 'name', 'id', 'amount', 'active'],
      ['City', 'Name', 'ID', 'Amount', 'Active'],
    );
    expect(await blob.text()).to.equal(expected);
    // Sorted by city: the reference came from the grid's own row order, so check that too.
    const cities = expected
      .split('\r\n')
      .slice(1, -1)
      .map((line) => line.split(',')[0]);
    expect(cities).to.deep.equal([...cities].sort());
    expect((await done).detail).to.deep.equal({
      format: 'csv',
      rowCount: grid.rowCount,
      columnCount: 5,
      size: blob.size,
      truncated: false,
    });
    expect(live()).to.equal(`Exported ${grid.rowCount} rows to CSV`);
  });

  it('follows RFC 4180 quoting, with optional byte order mark and delimiter', async () => {
    const data = [
      { a: 'plain', b: 'comma, here', n: 1.5 },
      { a: 'say "hi"', b: 'two\r\nlines', n: -2 },
      { a: ' padded ', b: 'semi;colon', n: null },
      { a: 'tab\there', b: 'Zoë 日本語 😀', n: 0 },
    ];
    const grid = await mount({
      columns: [{ id: 'a', header: 'A,1' }, { id: 'b' }, { id: 'n', type: 'number' }],
      data,
    });
    expect(await (await grid.exportCsv()).text()).to.equal(
      [
        '"A,1",b,n',
        'plain,"comma, here",1.5',
        '"say ""hi""","two\r\nlines",-2',
        '" padded ",semi;colon,',
        'tab\there,Zoë 日本語 😀,0',
        '',
      ].join('\r\n'),
    );
    const bytes = async (blob: Blob) => [...new Uint8Array(await blob.arrayBuffer())];
    const plain = await bytes(await grid.exportCsv());
    const marked = await bytes(await grid.exportCsv({ bom: true }));
    expect(marked.slice(0, 3)).to.deep.equal([0xef, 0xbb, 0xbf]);
    expect(marked.slice(3)).to.deep.equal(plain);
    expect(plain[0]).to.equal('"'.charCodeAt(0));

    const semi = await (await grid.exportCsv({ delimiter: ';', headers: false })).text();
    expect(semi.split('\r\n').slice(0, 3)).to.deep.equal([
      'plain;comma, here;1.5',
      '"say ""hi""";"two\r\nlines";-2'.split('\r\n')[0],
      'lines";-2',
    ]);
    expect(semi).to.contain('" padded ";"semi;colon";\r\n');
    const tabs = await (await grid.exportCsv({ delimiter: '\t', headers: false })).text();
    expect(tabs).to.contain('"tab\there"\tZoë 日本語 😀\t0\r\n');
  });

  it('guards text cells against formula injection by default, and only text cells', async () => {
    const data = [
      { t: '=HYPERLINK("http://x","y")', n: -5, s: '-7.5', d: '2024-03-05', b: true },
      { t: '+1 555 0100', n: 5, s: '=1+1', d: '=NOW()', b: '=TRUE()' },
      { t: '-dash', n: -0.25, s: '+3', d: null, b: false },
      { t: '@handle', n: null, s: null, d: null, b: null },
      { t: '\tcell', n: 1, s: '1e3', d: null, b: null },
      { t: '\rcell', n: 1, s: ' =2', d: null, b: null },
      { t: 'a=b', n: 1, s: null, d: null, b: null },
    ];
    const grid = await mount({
      columns: [
        { id: 't', header: '=T' },
        { id: 'n', type: 'number', format: { kind: 'currency', currency: 'USD' } },
        { id: 's', type: 'number' },
        // The text of a date is that of one zone, wherever the test runs.
        { id: 'd', type: 'date', format: { kind: 'date', timeZone: 'UTC' } },
        { id: 'b', type: 'boolean' },
      ],
      data,
      locale: 'en-US',
    });
    expect((await (await grid.exportCsv()).text()).split('\r\n')).to.deep.equal([
      "'=T,n,s,d,b",
      '"\'=HYPERLINK(""http://x"",""y"")",-5,-7.5,2024-03-05,true',
      "'+1 555 0100,5,'=1+1,'=NOW(),'=TRUE()",
      "'-dash,-0.25,+3,,false",
      "'@handle,,,,",
      "'\tcell,1,1e3,,",
      // Text in a number column that is not a number is guarded past its leading space too.
      '"\'\rcell",1,\' =2,,',
      'a=b,1,,,',
      '',
    ]);
    // Formatted numbers keep their sign unguarded.
    const formatted = await (await grid.exportCsv({ values: 'formatted', headers: false })).text();
    expect(formatted.split('\r\n')[0]).to.equal(
      '"\'=HYPERLINK(""http://x"",""y"")",-$5.00,-7.5,"Mar 5, 2024",true',
    );
    expect(formatted.split('\r\n')[2]).to.equal("'-dash,-$0.25,+3,,false");
    const open = await (await grid.exportCsv({ guardFormulas: false })).text();
    expect(open.split('\r\n').slice(0, 3)).to.deep.equal([
      '=T,n,s,d,b',
      '"=HYPERLINK(""http://x"",""y"")",-5,-7.5,2024-03-05,true',
      '+1 555 0100,5,=1+1,=NOW(),=TRUE()',
    ]);
  });

  it('exports the selected ranges, chosen columns, or nothing at all', async () => {
    const grid = await mount({ columns, data: people(30), rowId: 'id', locale: 'en-US' });
    grid.ranges = [{ startRow: 4, endRow: 6, startColumn: 'name', endColumn: 'amount' }];
    expect(await (await grid.exportCsv({ scope: 'range' })).text()).to.equal(
      referenceCsv(grid, ['name', 'amount'], ['Name', 'Amount'], 4, 6),
    );
    // Further ranges follow the first, under its headers.
    grid.ranges = [
      { startRow: 4, endRow: 5, startColumn: 'name', endColumn: 'amount' },
      { startRow: 9, endRow: 9, startColumn: 'id', endColumn: 'name' },
    ];
    expect(await (await grid.exportCsv({ scope: 'range' })).text()).to.equal(
      referenceCsv(grid, ['name', 'amount'], ['Name', 'Amount'], 4, 5) +
        referenceCsv(grid, ['id', 'name'], null, 9, 9),
    );
    // Without a range, the active cell.
    grid.ranges = [];
    grid.focusCell(2, 'city');
    expect(await (await grid.exportCsv({ scope: 'range', headers: false })).text()).to.equal(
      `${people(30)[2].city}\r\n`,
    );

    expect(
      await (await grid.exportCsv({ columns: ['city', 'nope', 'id', 'city'] })).text(),
    ).to.equal(referenceCsv(grid, ['city', 'id'], ['City', 'ID']));
    expect(
      await (await grid.exportCsv({ values: 'formatted', columns: ['amount'] })).text(),
    ).to.match(/^Amount\r\n(?:"?-?\$[\d,.]+"?\r\n|\r\n)+$/);

    grid.quickFilter = 'no such row anywhere';
    expect(await (await grid.exportCsv()).text()).to.equal('ID,Name,Amount,Joined,Active,City\r\n');
    // Without columns of its own and without generated ones, there is nothing to write.
    grid.autoColumns = false;
    grid.columns = [];
    const empty = await grid.exportCsv();
    expect(empty.size).to.equal(0);
  });

  it('ignores hostile options and reports misuse', async () => {
    const grid = await mount({ columns, data: people(5), rowId: 'id' });
    const baseline = await (await grid.exportCsv()).text();
    const hostile: unknown[] = [
      null,
      'csv',
      42,
      [],
      { scope: 'everything', delimiter: '|', bom: 'yes', headers: 1, values: 'pretty' },
      { columns: 'id', guardFormulas: null, signal: {}, downloadFileName: 7 },
      { unknown: () => 1, toString: null, constructor: 7 },
    ];
    for (const options of hostile) {
      expect(
        await (await grid.exportCsv(options as never)).text(),
        JSON.stringify(options),
      ).to.equal(baseline);
    }
    const detached = document.createElement('ae-grid');
    detached.columns = columns;
    detached.data = people(3);
    let error: Error | null = null;
    await detached.exportCsv().catch((reason: Error) => (error = reason));
    expect(String(error)).to.contain('connect the grid');
  });

  it('saves the file under a safe name when asked', async () => {
    const grid = await mount({ columns, data: people(3), rowId: 'id' });
    const saved: Array<{ name: string; href: string }> = [];
    const capture = (event: MouseEvent) => {
      const link = event.target as HTMLAnchorElement;
      if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download')) return;
      saved.push({ name: link.download, href: link.href });
      event.preventDefault();
    };
    document.addEventListener('click', capture, true);
    try {
      const blob = await grid.exportCsv({ downloadFileName: 'orders' });
      await grid.exportCsv({ downloadFileName: 'Q3 report.CSV' });
      await grid.exportCsv({ downloadFileName: '../../etc/pass<wd>\u0000' });
      await grid.exportCsv({ downloadFileName: '  ' });
      await grid.exportXlsx({ downloadFileName: 'orders.csv' });
      await grid.exportCsv();
      expect(saved.map((entry) => entry.name)).to.deep.equal([
        'orders.csv',
        'Q3 report.CSV',
        'etc pass wd.csv',
        'grid.csv',
        'orders.csv.xlsx',
      ]);
      expect(saved[0].href).to.match(/^blob:/);
      expect(await (await fetch(saved[0].href)).text()).to.equal(await blob.text());
      expect(document.querySelector('a[download]')).to.equal(null);
    } finally {
      document.removeEventListener('click', capture, true);
    }
  });
});

describe('ae-grid export: XLSX', () => {
  const data = [
    {
      id: 'a',
      name: 'Ada & <Co>',
      amount: 1234.5,
      joined: '2024-03-05',
      active: true,
      city: 'Oslo',
      seen: Date.UTC(2024, 2, 5, 13, 30),
      share: 0.256,
      count: 12,
    },
    {
      id: 'b',
      name: '=1+1',
      amount: -5,
      joined: '1999-12-31T00:00:00Z',
      active: false,
      city: null,
      seen: null,
      share: 1,
      count: -3,
    },
    {
      id: 'c',
      name: null,
      amount: null,
      joined: 'not a date',
      active: null,
      city: ' padded ',
      seen: 0,
      share: null,
      count: NaN,
    },
    {
      id: 'd',
      name: 'Zoë 日本語 😀',
      amount: '42',
      joined: null,
      active: 'maybe',
      city: 'two\nlines',
      seen: Date.UTC(1970, 0, 2),
      share: 0.5,
      count: 7,
    },
  ];
  const wide = [
    ...columns,
    {
      id: 'seen',
      header: 'Seen',
      type: 'date' as const,
      format: {
        kind: 'date' as const,
        dateStyle: 'short' as const,
        timeStyle: 'short' as const,
        timeZone: 'UTC',
      },
    },
    {
      id: 'share',
      header: 'Share',
      type: 'number' as const,
      format: { kind: 'percent' as const, minimumFractionDigits: 1 },
    },
    { id: 'count', header: 'Count', type: 'number' as const },
  ];

  for (const compress of [true, false]) {
    it(`writes a workbook with typed cells that reads back (${compress ? 'deflated' : 'stored'})`, async () => {
      const grid = await mount({ columns: wide, data, rowId: 'id', locale: 'en-US' });
      const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
      const blob = await grid.exportXlsx({ compress, sheetName: 'Orders [2024]' });
      expect(blob.type).to.equal(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      const book = await readWorkbook(blob);
      expect([...book.files.keys()]).to.deep.equal([
        '[Content_Types].xml',
        '_rels/.rels',
        'xl/workbook.xml',
        'xl/_rels/workbook.xml.rels',
        'xl/styles.xml',
        'xl/worksheets/sheet1.xml',
      ]);
      expect(book.files.get('xl/worksheets/sheet1.xml')?.method).to.equal(compress ? 8 : 0);
      for (const file of book.files.values()) xml(file.text);
      const workbook = xml((book.files.get('xl/workbook.xml') as { text: string }).text);
      expect(workbook.querySelector('sheet')?.getAttribute('name')).to.equal('Orders  2024');
      const types = (book.files.get('[Content_Types].xml') as { text: string }).text;
      for (const part of ['/xl/workbook.xml', '/xl/worksheets/sheet1.xml', '/xl/styles.xml']) {
        expect(types).to.contain(`PartName="${part}"`);
      }

      expect(book.rows).to.equal(5);
      const { cells } = book;
      const letters = 'ABCDEFGHI';
      // Header row: bold inline strings, frozen.
      wide.forEach((col, index) => {
        const head = cells.get(`${letters[index]}1`) as SheetCell;
        expect(head).to.deep.include({ type: 'inlineStr', value: col.header });
        expect(book.bold(head.style)).to.equal(true);
      });
      expect(book.sheet.querySelector('pane')?.getAttribute('state')).to.equal('frozen');
      expect(book.sheet.querySelectorAll('cols > col').length).to.equal(9);

      // Text: inline strings, never formulas, text preserved exactly.
      expect(cells.get('B2')).to.deep.include({ type: 'inlineStr', value: 'Ada & <Co>' });
      expect(cells.get('B3')).to.deep.include({ type: 'inlineStr', value: '=1+1' });
      expect(book.sheet.querySelector('f'), 'no formula cells').to.equal(null);
      expect(cells.has('B4'), 'empty cells are left out').to.equal(false);
      expect(cells.get('B5')?.value).to.equal('Zoë 日本語 😀');
      expect(cells.get('F4')?.value).to.equal(' padded ');
      expect(cells.get('F5')?.value).to.equal('two\nlines');

      // Numbers: numeric cells with the column's number format.
      expect(cells.get('C2')).to.deep.include({ type: null, value: '1234.5' });
      expect(book.format((cells.get('C2') as SheetCell).style)).to.equal('"$"#,##0.00');
      expect(cells.get('C3')?.value).to.equal('-5');
      expect(cells.has('C4')).to.equal(false);
      expect(cells.get('C5'), 'numeric text in a number column').to.deep.include({
        type: null,
        value: '42',
      });
      expect(Number(cells.get('H2')?.value)).to.equal(0.256);
      expect(book.format((cells.get('H2') as SheetCell).style)).to.equal('0.0%');
      expect(cells.get('I2')).to.deep.include({ type: null, value: '12', style: 0 });
      expect(cells.has('I4'), 'NaN is empty').to.equal(false);

      // Dates: serial numbers with a date format; what is not a date stays text.
      expect(Number(cells.get('D2')?.value)).to.equal(serial('2024-03-05'));
      expect(book.format((cells.get('D2') as SheetCell).style)).to.equal('yyyy-mm-dd');
      expect(Number(cells.get('D3')?.value)).to.equal(serial('1999-12-31'));
      expect(cells.get('D4')).to.deep.include({ type: 'inlineStr', value: 'not a date' });
      expect(Number(cells.get('G2')?.value)).to.be.closeTo(serial('2024-03-05T13:30:00Z'), 1e-9);
      expect(book.format((cells.get('G2') as SheetCell).style)).to.equal('yyyy-mm-dd hh:mm:ss');
      expect(Number(cells.get('G5')?.value)).to.equal(25570);

      // Booleans.
      expect(cells.get('E2')).to.deep.include({ type: 'b', value: '1' });
      expect(cells.get('E3')).to.deep.include({ type: 'b', value: '0' });
      expect(cells.get('E5')).to.deep.include({ type: 'inlineStr', value: 'maybe' });

      expect((await done).detail).to.deep.equal({
        format: 'xlsx',
        rowCount: 4,
        columnCount: 9,
        size: blob.size,
        truncated: false,
      });
      expect(live()).to.equal('Exported 4 rows to XLSX');
    });
  }

  it('writes the text the grid shows when asked, and survives awkward values', async () => {
    const grid = await mount({ columns: wide, data, rowId: 'id', locale: 'en-US' });
    const shown = await readWorkbook(
      await grid.exportXlsx({ values: 'formatted', headers: false }),
    );
    expect(shown.rows).to.equal(4);
    expect(shown.sheet.querySelector('pane')).to.equal(null);
    for (const [ref, id] of [
      ['C1', 'amount'],
      ['D1', 'joined'],
      ['E1', 'active'],
      ['H1', 'share'],
    ] as const) {
      expect(shown.cells.get(ref)).to.deep.include({
        type: 'inlineStr',
        value: grid.getCellElement(0, id)?.textContent,
      });
    }
    expect(shown.cells.get('C1')?.value).to.equal('$1,234.50');

    const awkward = await mount({
      columns: [{ id: 't' }, { id: 'n', type: 'number' }, { id: 'd', type: 'date' }],
      data: [
        {
          t: 'bell\u0007 and \u000bvt',
          n: 12345678901234567890n,
          d: new Date(Date.UTC(2024, 0, 1)),
        },
        { t: '_x0041_ stays', n: '9007199254740993', d: -1e18 },
        { t: 'x'.repeat(40000), n: Infinity, d: new Date(NaN) },
        { t: ']]> <![CDATA[ &amp; \ud83d', n: 2 ** 53, d: '1899-12-31' },
        { t: 5, n: true, d: 8.64e15 },
      ],
    });
    const book = await readWorkbook(await awkward.exportXlsx({ sheetName: "'/\\?*[]:'" }));
    expect(
      xml((book.files.get('xl/workbook.xml') as { text: string }).text)
        .querySelector('sheet')
        ?.getAttribute('name'),
    ).to.equal('Sheet1');
    expect(book.cells.get('A2')?.value).to.equal('bell and vt');
    expect(book.cells.get('A3')?.value).to.equal('_x005F_x0041_ stays');
    expect(book.cells.get('A4')?.value?.length).to.equal(32767);
    expect(book.cells.get('A5')?.value).to.equal(']]> <![CDATA[ &amp; \ufffd');
    expect(book.cells.get('A6')).to.deep.include({ type: 'inlineStr', value: '5' });
    // Integers beyond 2^53 are text, so no digit is lost.
    expect(book.cells.get('B2')).to.deep.include({
      type: 'inlineStr',
      value: '12345678901234567890',
    });
    expect(book.cells.get('B3')).to.deep.include({ type: 'inlineStr', value: '9007199254740993' });
    expect(book.cells.has('B4'), 'Infinity is empty').to.equal(false);
    // The column holds integers beyond 2^53, so all of it is text: one column, one cell type.
    expect(book.cells.get('B5')).to.deep.include({ type: 'inlineStr', value: String(2 ** 53) });
    expect(Number(book.cells.get('C2')?.value)).to.equal(serial('2024-01-01'));
    // Dates a sheet cannot hold are not written as serial numbers.
    for (const ref of ['C3', 'C5', 'C6'])
      expect(book.cells.get(ref)?.type ?? 'inlineStr', ref).to.equal('inlineStr');
    expect(book.cells.has('C4')).to.equal(false);
  });

  it('exports ranges, and stops when aborted', async () => {
    const grid = await mount({ columns: wide, data, rowId: 'id', locale: 'en-US' });
    grid.ranges = [{ startRow: 1, endRow: 2, startColumn: 'amount', endColumn: 'joined' }];
    const book = await readWorkbook(await grid.exportXlsx({ scope: 'range' }));
    expect(book.rows).to.equal(3);
    expect([...book.cells.keys()]).to.deep.equal(['A1', 'B1', 'A2', 'B2', 'B3']);
    expect(book.cells.get('A1')?.value).to.equal('Amount');
    expect(book.cells.get('A2')?.value).to.equal('-5');

    const aborted = new AbortController();
    aborted.abort();
    for (const run of [
      () => grid.exportCsv({ signal: aborted.signal }),
      () => grid.exportXlsx({ signal: aborted.signal }),
    ]) {
      let error: Error | null = null;
      await run().catch((reason: Error) => (error = reason));
      expect((error as unknown as Error).name).to.equal('AbortError');
    }
    // Aborted while running.
    const large = await mount(columnar(300_000, 4));
    const controller = new AbortController();
    large.addEventListener('ae-grid-export-progress', () => controller.abort(), { once: true });
    let finished = false;
    large.addEventListener('ae-grid-export', () => (finished = true));
    let error: Error | null = null;
    await large
      .exportXlsx({ signal: controller.signal })
      .catch((reason: Error) => (error = reason));
    expect((error as unknown as Error).name).to.equal('AbortError');
    expect(finished).to.equal(false);
  });

  it('exports 1,000,000 rows to CSV and XLSX in slices without freezing the page', async function () {
    this.timeout(170000);
    // More rows than a sheet holds, so the XLSX limit is exercised as well.
    const total = 1_050_000;
    const { data: big, columns: defs } = columnar(total, 5);
    const grid = await mount({ data: big, columns: defs });
    const cols = big.columns as Record<string, Float64Array>;
    const record = (i: number) => [0, 1, 2, 3, 4].map((c) => String(cols[`c${c}`][i]));

    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    const progress: Array<{ operation: string; rowsDone: number; rowCount: number }> = [];
    grid.addEventListener('ae-grid-export-progress', (event) =>
      progress.push((event as CustomEvent).detail),
    );
    try {
      const csv = await grid.exportCsv();
      const csvTicks = ticks;
      expect(csvTicks, 'timers ran during the CSV export').to.be.greaterThan(10);
      expect(progress.length).to.be.greaterThan(2);
      expect(progress[0]).to.deep.include({ operation: 'csv', rowCount: total });
      const text = await csv.text();
      const lines = text.split('\r\n');
      expect(lines.length).to.equal(total + 2);
      expect(lines[0]).to.equal('C0,C1,C2,C3,C4');
      for (const i of [0, 1, 65_535, 524_288, 1_048_575, total - 1]) {
        expect(lines[i + 1], `row ${i}`).to.equal(record(i).join(','));
      }
      expect(lines[total + 1]).to.equal('');

      ticks = 0;
      progress.length = 0;
      const done = nextEvent<AeGridExportEventDetail>(grid, 'ae-grid-export');
      const xlsx = await grid.exportXlsx();
      expect(ticks, 'timers ran during the XLSX export').to.be.greaterThan(10);
      expect(progress[0]).to.deep.include({ operation: 'xlsx', rowCount: total });
      // A sheet holds 1,048,576 rows including the header; the rest is reported as left out.
      expect((await done).detail).to.deep.equal({
        format: 'xlsx',
        rowCount: 1_048_575,
        columnCount: 5,
        size: xlsx.size,
        truncated: true,
      });
      expect(live()).to.equal('Exported the first 1,048,575 rows to XLSX; the rest did not fit');

      // Read the sheet back as a stream: checksum, size, row count, first and last rows.
      const entries = await zipEntries(xlsx);
      const sheet = entries[entries.length - 1];
      expect(sheet.name).to.equal('xl/worksheets/sheet1.xml');
      expect(sheet.method).to.equal(8);
      const reader = inflated(sheet).getReader();
      const decoder = new TextDecoder();
      let crc = 0xffffffff;
      let size = 0;
      let rows = 0;
      let head = '';
      let tail = '';
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        crc = crcUpdate(crc, value);
        size += value.length;
        const piece = decoder.decode(value, { stream: true });
        // Carry 7 characters: enough to complete a marker cut by the chunk boundary, too few to hold one.
        const chunk = tail.slice(-7) + piece;
        for (let at = chunk.indexOf('<row r="'); at >= 0; at = chunk.indexOf('<row r="', at + 8)) {
          rows++;
        }
        if (head.length < 4000) head += piece;
        tail = (tail + piece).slice(-4000);
      }
      expect(size).to.equal(sheet.size);
      expect((crc ^ 0xffffffff) >>> 0).to.equal(sheet.crc);
      expect(rows).to.equal(1_048_576);
      const rowXml = (r: number, i: number) =>
        `<row r="${r}">${record(i)
          .map((value, c) => `<c r="${'ABCDE'[c]}${r}"><v>${value}</v></c>`)
          .join('')}</row>`;
      expect(head).to.contain(`${rowXml(2, 0)}${rowXml(3, 1)}`);
      expect(tail.endsWith(`${rowXml(1_048_576, 1_048_574)}</sheetData></worksheet>`)).to.equal(
        true,
      );
    } finally {
      clearInterval(timer);
    }
  });
});
