import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridCopyEventDetail,
  AeGridPasteChange,
  AeGridPasteEventDetail,
} from '../src/index';
import { columnar, mount, nextEvent, people, peopleColumns, root } from './helpers';

const live = () => (document.querySelector('[data-ae-grid-announcer]') as HTMLElement).textContent;

/** Dispatch a clipboard event the way the browser does for Ctrl/⌘+C and Ctrl/⌘+V. */
function clipboardEvent(type: 'copy' | 'paste', target: Element, text?: string) {
  const data = new DataTransfer();
  if (text !== undefined) data.setData('text/plain', text);
  const event = new ClipboardEvent(type, {
    clipboardData: data,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

const focusedCell = (grid: AeGrid) => root(grid).activeElement as HTMLElement;

/** The reference: tab-separated text of a rectangle, from what the grid reports for each row. */
function reference(
  grid: AeGrid,
  startRow: number,
  endRow: number,
  ids: string[],
  text: (value: unknown, id: string) => string,
): string {
  const lines: string[] = [];
  for (let r = startRow; r <= endRow; r++) {
    const data = grid.getRow(r)?.data as Record<string, unknown>;
    lines.push(ids.map((id) => text(data[id], id)).join('\t'));
  }
  return lines.join('\n');
}

/** Replace the browser clipboard for one test, recording what is written. */
function fakeClipboard(mode: 'ok' | 'refuse' | 'text-only') {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
  const written: { text: string | null; html: string | null; calls: number } = {
    text: null,
    html: null,
    calls: 0,
  };
  const fake = {
    async write(items: ClipboardItem[]) {
      written.calls++;
      if (mode !== 'ok') throw new DOMException('Write permission denied.', 'NotAllowedError');
      const item = items[0];
      written.text = await (await item.getType('text/plain')).text();
      written.html = item.types.includes('text/html')
        ? await (await item.getType('text/html')).text()
        : null;
    },
    async writeText(text: string) {
      written.calls++;
      if (mode === 'refuse') throw new DOMException('Write permission denied.', 'NotAllowedError');
      written.text = text;
    },
  };
  Object.defineProperty(navigator, 'clipboard', { value: fake, configurable: true });
  return {
    written,
    restore() {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
      if (original) Object.defineProperty(Navigator.prototype, 'clipboard', original);
    },
  };
}

const usColumns = [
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

describe('ae-grid clipboard: copy', () => {
  it('copies the range as formatted tab-separated text and an HTML table in the copy event', async () => {
    const grid = await mount({
      columns: usColumns,
      data: people(40),
      rowId: 'id',
      locale: 'en-US',
      sort: [{ column: 'amount', direction: 'desc' }],
    });
    grid.ranges = [{ startRow: 2, endRow: 5, startColumn: 'name', endColumn: 'active' }];
    grid.focusCell(2, 'name');
    const copied = nextEvent<AeGridCopyEventDetail>(grid, 'ae-grid-copy');
    const event = clipboardEvent('copy', focusedCell(grid));
    expect(event.defaultPrevented).to.equal(true);

    // What the cells show, read from the DOM, is the reference.
    const shown: string[] = [];
    for (let r = 2; r <= 5; r++) {
      shown.push(
        ['name', 'amount', 'joined', 'active']
          .map((id) => grid.getCellElement(r, id)?.textContent ?? '')
          .join('\t'),
      );
    }
    const text = event.clipboardData?.getData('text/plain');
    expect(text).to.equal(shown.join('\n'));
    expect(text).to.match(/\$\d/);
    expect(text).to.match(/, 2024/);

    const html = event.clipboardData?.getData('text/html') as string;
    const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
    const cells = [...(table as HTMLTableElement).rows].map((row) =>
      [...row.cells].map((cell) => cell.textContent).join('\t'),
    );
    expect(cells.join('\n')).to.equal(text);

    expect((await copied).detail).to.deep.equal({
      rowCount: 4,
      columnCount: 4,
      cellCount: 16,
      written: true,
      truncated: false,
      source: 'user',
    });
    expect(live()).to.equal('Copied 4 rows and 4 columns');
  });

  it('copies the active cell when there is no range, and leaves other targets alone', async () => {
    const grid = await mount({
      columns: usColumns,
      data: people(10),
      rowId: 'id',
      locale: 'en-US',
    });
    grid.focusCell(3, 'city');
    const event = clipboardEvent('copy', focusedCell(grid));
    expect(event.clipboardData?.getData('text/plain')).to.equal(people(10)[3].city);

    // The header row has nothing to copy, and editors inside the grid keep their own clipboard.
    grid.focusCell(-1, 'city');
    expect(clipboardEvent('copy', focusedCell(grid)).defaultPrevented).to.equal(false);
    const input = document.createElement('input');
    (root(grid).querySelector('[part="body"]') as HTMLElement).append(input);
    expect(clipboardEvent('copy', input).defaultPrevented).to.equal(false);
    expect(clipboardEvent('paste', input, 'x').defaultPrevented).to.equal(false);
    input.remove();
    // A copy outside the grid is not touched.
    expect(clipboardEvent('copy', document.body).defaultPrevented).to.equal(false);
  });

  it('quotes tabs, line breaks and quotes, and never writes HTML from cell text', async () => {
    const data = [
      { a: 'plain', b: 'tab\there' },
      { a: 'two\nlines', b: 'say "hi"' },
      { a: '"quoted"', b: 'cr\r\nlf' },
      { a: '<img src=x onerror=alert(1)>', b: '&amp;' },
    ];
    const grid = await mount({ columns: [{ id: 'a' }, { id: 'b' }], data });
    grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'a', endColumn: 'b' }];
    grid.focusCell(0, 'a');
    const event = clipboardEvent('copy', focusedCell(grid));
    expect(event.clipboardData?.getData('text/plain')).to.equal(
      [
        'plain\t"tab\there"',
        '"two\nlines"\t"say ""hi"""',
        '"""quoted"""\t"cr\r\nlf"',
        '<img src=x onerror=alert(1)>\t&amp;',
      ].join('\n'),
    );
    const html = event.clipboardData?.getData('text/html') as string;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('img')).to.equal(null);
    expect(doc.querySelectorAll('td')[6].textContent).to.equal('<img src=x onerror=alert(1)>');
    expect(doc.querySelectorAll('td')[7].textContent).to.equal('&amp;');
    // The text survives a round trip through paste.
    grid.ranges = [];
    grid.focusCell(0, 'a');
    const pasted = grid.paste(event.clipboardData?.getData('text/plain') as string);
    expect(pasted?.changes.map((change) => change.value)).to.deep.equal(
      data.flatMap((row) => [row.a, row.b]),
    );
  });

  it('guards text whose first character after spaces or line breaks starts a formula', async () => {
    // A spreadsheet trims a cell before it decides whether the cell is a formula.
    const risky = ['  =1+1', '\n=1+1', ' \t+1', '\u00a0-1', '\r\n@x', '\ufeff=1', ' \u2003=1'];
    const plain = ['  a=1', ' 1+1', 'x -1', ' ', '', ' . =1'];
    const texts = [...risky, ...plain];
    const grid = await mount({
      columns: [
        { id: 'text', header: ' =HEAD()' },
        { id: 'n', header: 'N', type: 'number' },
        { id: 'd', header: 'D', type: 'date', format: { kind: 'date', dateStyle: 'short' } },
      ],
      data: texts.map((text) => ({ text, n: -5, d: Date.UTC(2024, 0, 2) })),
      locale: 'en-US',
      timeZone: 'UTC',
    });
    grid.ranges = [{ startRow: 0, endRow: texts.length - 1, startColumn: 'text', endColumn: 'd' }];
    const expected = [...risky.map((text) => `'${text}`), ...plain];
    const clipboard = fakeClipboard('ok');
    try {
      await grid.copy({ headers: true, guardFormulas: true });
      const table = new DOMParser()
        .parseFromString(clipboard.written.html as string, 'text/html')
        .querySelector('table') as HTMLTableElement;
      const column = (index: number) =>
        [...table.querySelectorAll(`td:nth-child(${index})`)].map((el) => el.textContent);
      // The HTML flavour: a line break inside a cell is a <br>, so compare without it.
      const flat = (text: string | null) => (text ?? '').replace(/[\r\n]/g, '');
      expect(table.querySelector('th')?.textContent).to.equal("' =HEAD()");
      expect(column(1).map(flat)).to.deep.equal(expected.map(flat));
      // Numbers and dates are not text a model or a user could have shaped: never prefixed.
      expect(new Set(column(2))).to.deep.equal(new Set(['-5']));
      expect(new Set(column(3))).to.deep.equal(new Set(['1/2/24']));

      // The plain-text flavour: the same cells, quoted where they hold a tab or a line break.
      expect((clipboard.written.text as string).split('\n')[0]).to.equal("' =HEAD()\tN\tD");
      const rows = await grid.copy({ guardFormulas: true });
      const quoted = (text: string, special: RegExp) =>
        special.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
      expect(rows.text).to.equal(
        expected.map((text) => `${quoted(text, /[\t\n\r"]/)}\t-5\t1/2/24`).join('\n'),
      );

      // Without the guard the text is copied as it is.
      const open = await grid.copy({ guardFormulas: false });
      expect(open.text.startsWith('  =1+1\t-5')).to.equal(true);
    } finally {
      clipboard.restore();
    }

    // CSV, formatted and raw: the same cells are prefixed, numbers and dates are not.
    // A CSV field is quoted when it holds a separator or a line break, or begins or ends with a space.
    const quoted = (text: string) =>
      /[",\n\r]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    for (const values of ['formatted', 'raw'] as const) {
      const csv = await (await grid.exportCsv({ values })).text();
      const dates = values === 'raw' ? '2024-01-02' : '1/2/24';
      expect(csv.replace(/^\ufeff/, '')).to.equal(
        ["' =HEAD(),N,D", ...expected.map((text) => `${quoted(text)},-5,${dates}`), ''].join(
          '\r\n',
        ),
      );
    }
  });

  it('guards a formula behind any white space or zero-width character, in every flavour', async () => {
    // Everything a spreadsheet, or the reader of an HTML table, may skip before it looks at the
    // first character: the white space of Unicode and the characters that have no width.
    const leading = [
      ' ',
      '\t',
      '\r',
      '\n',
      '\v',
      '\f',
      '\u0085',
      '\u00a0',
      '\u1680',
      '\u180e',
      ...Array.from({ length: 11 }, (_, index) => String.fromCharCode(0x2000 + index)),
      '\u200b',
      '\u200c',
      '\u200d',
      '\u2028',
      '\u2029',
      '\u202f',
      '\u205f',
      '\u2060',
      '\u3000',
      '\ufeff',
      // Several in a row, of different kinds.
      ' \n\u00a0\u200b',
      '\u3000\u2060 ',
    ];
    const starts = ['=', '+', '-', '@'];
    const risky = leading.flatMap((space) => starts.map((start) => `${space}${start}1`));
    risky.push(' =HYPERLINK("http://example.test";"x")', '\n=HYPERLINK("http://example.test";"x")');
    // The same characters in front of ordinary text are left alone.
    const plain = leading.filter((space) => space !== '\t' && space !== '\r').map((s) => `${s}a=1`);
    const texts = [...risky, ...plain];
    const guarded = [...risky.map((text) => `'${text}`), ...plain];

    /** Fields of delimited text, with quoted fields read back. */
    const fields = (text: string, delimiter: string): string[][] => {
      const rows: string[][] = [[]];
      let field = '';
      let quoted = false;
      for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (quoted) {
          if (ch === '"' && text[i + 1] === '"') {
            field += '"';
            i += 1;
          } else if (ch === '"') quoted = false;
          else field += ch;
        } else if (ch === '"' && field === '') quoted = true;
        else if (ch === delimiter) {
          rows[rows.length - 1].push(field);
          field = '';
        } else if (ch === '\n' || (ch === '\r' && text[i + 1] === '\n')) {
          if (ch === '\r') i += 1;
          rows[rows.length - 1].push(field);
          field = '';
          rows.push([]);
        } else field += ch;
      }
      rows[rows.length - 1].push(field);
      return rows;
    };
    // The HTML flavour writes a line break inside a cell as an element: compare without them.
    const flat = (text: string | null) => (text ?? '').replace(/[\r\n\u2028\u2029]/g, '');
    const cellsOf = (html: string, selector: string) =>
      [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll(selector)].map((el) =>
        flat(el.textContent),
      );

    // Cells: text is prefixed; numbers, dates and plain booleans are not.
    const grid = await mount({
      columns: [
        { id: 'text', header: 'Text' },
        { id: 'n', header: 'N', type: 'number' },
        { id: 'd', header: 'D', type: 'date', format: { kind: 'date', dateStyle: 'short' } },
        { id: 'b', header: 'B', type: 'boolean' },
      ],
      data: texts.map((text) => ({ text, n: -5, d: Date.UTC(2024, 0, 2), b: true })),
      locale: 'en-US',
      timeZone: 'UTC',
      editable: true,
    });
    const all = { startRow: 0, endRow: texts.length - 1, startColumn: 'text', endColumn: 'b' };
    const typed = ['-5', '1/2/24', 'true'];
    const clipboard = fakeClipboard('ok');
    try {
      grid.ranges = [all];
      const copied = await grid.copy({ guardFormulas: true });
      const copiedRows = fields(copied.text, '\t');
      expect(copiedRows.map((row) => row[0])).to.deep.equal(guarded);
      for (const row of copiedRows) expect(row.slice(1)).to.deep.equal(typed);
      expect(cellsOf(clipboard.written.html as string, 'td:first-child')).to.deep.equal(
        guarded.map(flat),
      );
      expect(new Set(cellsOf(clipboard.written.html as string, 'td:nth-child(2)'))).to.deep.equal(
        new Set(['-5']),
      );

      for (const values of ['formatted', 'raw'] as const) {
        const csv = (await (await grid.exportCsv({ values })).text()).replace(/^\ufeff/, '');
        const csvRows = fields(csv, ',').slice(1, texts.length + 1);
        expect(
          csvRows.map((row) => row[0]),
          values,
        ).to.deep.equal(guarded);
        expect(new Set(csvRows.map((row) => row[1])), values).to.deep.equal(new Set(['-5']));
        expect(new Set(csvRows.map((row) => row[3])), values).to.deep.equal(new Set(['true']));
      }

      // Cutting writes the same text as copying before it clears the cells.
      grid.ranges = [all];
      const cut = await grid.cut({ guardFormulas: true });
      expect(cut.written).to.equal(true);
      expect(fields(cut.text, '\t').map((row) => row[0])).to.deep.equal(guarded);
      expect(fields(clipboard.written.text as string, '\t').map((row) => row[0])).to.deep.equal(
        guarded,
      );
      expect(cellsOf(clipboard.written.html as string, 'td:first-child')).to.deep.equal(
        guarded.map(flat),
      );
    } finally {
      clipboard.restore();
    }

    // Column headers and the lines of header groups above them.
    const heads = leading.map(
      (space, index) => `${space}${starts[index % starts.length]}H${index}`,
    );
    const groups = leading.map(
      (space, index) => `${space}${starts[index % starts.length]}G${index}`,
    );
    const headed = await mount({
      columns: heads.map((header, index) => ({ id: `c${index}`, header })),
      columnGroups: groups.map((header, index) => ({
        id: `g${index}`,
        header,
        children: [`c${index}`],
      })),
      data: [Object.fromEntries(heads.map((_, index) => [`c${index}`, 'x']))],
    });
    const headerCopy = fakeClipboard('ok');
    try {
      headed.ranges = [
        { startRow: 0, endRow: 0, startColumn: 'c0', endColumn: `c${heads.length - 1}` },
      ];
      const copied = await headed.copy({ headers: true, groupHeaders: true, guardFormulas: true });
      const lines = fields(copied.text, '\t');
      expect(lines[0]).to.deep.equal(groups.map((text) => `'${text}`));
      expect(lines[1]).to.deep.equal(heads.map((text) => `'${text}`));
      expect(cellsOf(headerCopy.written.html as string, 'th')).to.deep.equal(
        [...groups, ...heads].map((text) => flat(`'${text}`)),
      );
      const csv = (await (await headed.exportCsv({ groupHeaders: true })).text()).replace(
        /^\ufeff/,
        '',
      );
      const csvLines = fields(csv, ',');
      expect(csvLines[0]).to.deep.equal(groups.map((text) => `'${text}`));
      expect(csvLines[1]).to.deep.equal(heads.map((text) => `'${text}`));
    } finally {
      headerCopy.restore();
    }

    // The headers of a pivot come from the data.
    const keys = leading.map((space, index) => `${space}=K${index}`);
    const pivoted = await mount({
      columns: [
        { id: 'region', header: 'Region' },
        { id: 'key', header: 'Key' },
        { id: 'amount', header: 'Amount', type: 'number' },
      ],
      data: keys.map((key) => ({ region: 'North', key, amount: 1 })),
      pivot: {
        rows: [{ column: 'region' }],
        columns: [{ column: 'key' }],
        values: [{ column: 'amount', aggregate: 'sum' }],
      },
    });
    const pivotCopy = fakeClipboard('ok');
    try {
      const csv = (await (await pivoted.exportCsv({ groupHeaders: true })).text()).replace(
        /^\ufeff/,
        '',
      );
      const written = new Set(fields(csv, ',').slice(0, 2).flat());
      for (const key of keys) {
        expect(written.has(`'${key}`), JSON.stringify(key)).to.equal(true);
        expect(written.has(key), JSON.stringify(key)).to.equal(false);
      }
      const shown = pivoted.getPivotColumns().map((column) => column.id);
      pivoted.ranges = [
        { startRow: 0, endRow: 0, startColumn: shown[0], endColumn: shown[shown.length - 1] },
      ];
      await pivoted.whenIdle();
      const copied = await pivoted.copy({ headers: true, groupHeaders: true, guardFormulas: true });
      const copiedHeads = new Set(fields(copied.text, '\t').slice(0, 2).flat());
      const htmlHeads = new Set(cellsOf(pivotCopy.written.html as string, 'th'));
      for (const key of keys) {
        expect(copiedHeads.has(`'${key}`), JSON.stringify(key)).to.equal(true);
        expect(htmlHeads.has(flat(`'${key}`)), JSON.stringify(key)).to.equal(true);
        expect(htmlHeads.has(flat(key)), JSON.stringify(key)).to.equal(false);
      }
    } finally {
      pivotCopy.restore();
    }

    // The labels of group rows and the row labels of a pivot are text from the data as well.
    const shownIds = (grid: AeGrid) =>
      (grid.pivot ? grid.getPivotColumns() : grid.columns).map((column) => column.id as string);
    const labelled = async (grid: AeGrid, options: Record<string, unknown>, count: number) => {
      const labels = fakeClipboard('ok');
      try {
        const csv = (await (await grid.exportCsv(options)).text()).replace(/^\ufeff/, '');
        const csvLabels = fields(csv, ',').map((row) => row[0]);
        grid.ranges = [
          {
            startRow: 0,
            endRow: grid.rowCount - 1,
            startColumn: shownIds(grid)[0],
            endColumn: shownIds(grid).at(-1) as string,
          },
        ];
        await grid.whenIdle();
        const copied = await grid.copy({ ...options, guardFormulas: true });
        const textLabels = fields(copied.text, '\t').map((row) => row[0]);
        const htmlLabels = cellsOf(labels.written.html as string, 'td:first-child');
        for (const key of keys) {
          // The key alone (a cell) or followed by a count (the label of a group row).
          const guarded = (label: string, text: string) =>
            label === text || label.startsWith(`${text} (`);
          const label = JSON.stringify(key);
          expect(
            csvLabels.filter((text) => guarded(text, `'${key}`)),
            label,
          ).to.have.length(count);
          expect(
            csvLabels.some((text) => guarded(text, key)),
            label,
          ).to.equal(false);
          expect(
            textLabels.filter((text) => guarded(text, `'${key}`)),
            label,
          ).to.have.length(count);
          expect(
            textLabels.some((text) => guarded(text, key)),
            label,
          ).to.equal(false);
          expect(
            htmlLabels.filter((text) => guarded(text, flat(`'${key}`))),
            label,
          ).to.have.length(count);
          expect(
            htmlLabels.some((text) => guarded(text, flat(key))),
            label,
          ).to.equal(false);
        }
      } finally {
        labels.restore();
      }
    };
    const grouped = await mount({
      columns: [
        { id: 'key', header: 'Key' },
        { id: 'amount', header: 'Amount', type: 'number', aggregate: 'sum' },
      ],
      data: keys.map((key) => ({ key, amount: 1 })),
      view: { group: [{ column: 'key' }], expansion: { default: 'expanded' } },
    });
    // A group row and the one row under it both start with the key.
    await labelled(grouped, { groupRows: true }, 2);
    const byRow = await mount({
      columns: [
        { id: 'key', header: 'Key' },
        { id: 'amount', header: 'Amount', type: 'number' },
      ],
      data: keys.map((key) => ({ key, amount: 1 })),
      pivot: { rows: [{ column: 'key' }], values: [{ column: 'amount', aggregate: 'sum' }] },
    });
    await labelled(byRow, {}, 1);
  });

  it('guards boolean labels and headers in both clipboard flavours and in CSV', async () => {
    const grid = await mount({
      columns: [
        { id: 'id', header: '=SUM(A1)' },
        {
          id: 'active',
          header: '@Active',
          type: 'boolean',
          format: { kind: 'boolean', trueText: '=1+1', falseText: '-no' },
        },
        { id: 'plain', header: 'Plain', type: 'boolean' },
      ],
      data: [
        { id: 'a', active: true, plain: true },
        { id: 'b', active: false, plain: false },
      ],
    });
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'plain' }];
    const clipboard = fakeClipboard('ok');
    try {
      const guarded = await grid.copy({ headers: true, guardFormulas: true });
      expect(guarded.text).to.equal(
        ["'=SUM(A1)\t'@Active\tPlain", "a\t'=1+1\ttrue", "b\t'-no\tfalse"].join('\n'),
      );
      const table = new DOMParser()
        .parseFromString(clipboard.written.html as string, 'text/html')
        .querySelector('table') as HTMLTableElement;
      const cellsOf = (selector: string) =>
        [...table.querySelectorAll(selector)].map((el) => el.textContent);
      expect(cellsOf('th')).to.deep.equal(["'=SUM(A1)", "'@Active", 'Plain']);
      expect(cellsOf('td')).to.deep.equal(['a', "'=1+1", 'true', 'b', "'-no", 'false']);

      // Without the guard the text is copied as it is shown.
      const open = await grid.copy({ headers: true, guardFormulas: false });
      expect(open.text.split('\n')[1]).to.equal('a\t=1+1\ttrue');
    } finally {
      clipboard.restore();
    }
    // A CSV file is guarded by default; raw booleans are not text and stay as they are.
    const lines = async (options?: Parameters<typeof grid.exportCsv>[0]) =>
      (await (await grid.exportCsv(options)).text()).split(/\r?\n/).slice(0, 3);
    expect(await lines({ values: 'formatted' })).to.deep.equal([
      "'=SUM(A1),'@Active,Plain",
      "a,'=1+1,true",
      "b,'-no,false",
    ]);
    expect(await lines()).to.deep.equal([
      "'=SUM(A1),'@Active,Plain",
      'a,true,true',
      'b,false,false',
    ]);
  });

  it('copies raw values, headers and guarded formulas on request', async () => {
    const grid = await mount({
      columns: usColumns,
      data: [
        {
          id: '=1+1',
          name: '-minus',
          amount: -1234.5,
          joined: '2024-03-05',
          active: true,
          city: '@x',
        },
        { id: 'p1', name: null, amount: null, joined: null, active: false, city: '+1 555' },
      ],
      locale: 'en-US',
    });
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'city' }];
    const clipboard = fakeClipboard('ok');
    try {
      const formatted = await grid.copy();
      expect(formatted.text).to.equal(
        ['=1+1\t-minus\t-$1,234.50\tMar 5, 2024\tYes\t@x', 'p1\t\t\t\tNo\t+1 555'].join('\n'),
      );
      expect(formatted.written).to.equal(true);
      expect(clipboard.written.text).to.equal(formatted.text);
      expect(clipboard.written.html).to.contain('<td>-$1,234.50</td>');

      const raw = await grid.copy({ values: 'raw', headers: true, html: false });
      expect(raw.text).to.equal(
        [
          'ID\tName\tAmount\tJoined\tActive\tCity',
          '=1+1\t-minus\t-1234.5\t2024-03-05\ttrue\t@x',
          'p1\t\t\t\tfalse\t+1 555',
        ].join('\n'),
      );
      expect(raw).to.deep.include({ rowCount: 2, columnCount: 6, cellCount: 12, truncated: false });
      expect(clipboard.written.html).to.equal(null);

      // Text cells are guarded, numbers are not.
      const guarded = await grid.copy({ values: 'raw', guardFormulas: true });
      expect(guarded.text).to.equal(
        ["'=1+1\t'-minus\t-1234.5\t2024-03-05\ttrue\t'@x", "p1\t\t\t\tfalse\t'+1 555"].join('\n'),
      );

      // The same options as defaults for Ctrl+C; unknown values are ignored.
      grid.clipboardOptions = { values: 'raw', headers: 'yes', nonsense: 1 } as never;
      expect(grid.clipboardOptions).to.deep.equal({
        values: 'raw',
        headers: false,
        html: true,
        guardFormulas: false,
        groupRows: false,
      });
      grid.focusCell(0, 'amount');
      grid.ranges = [{ startRow: 0, startColumn: 'amount' }];
      const event = clipboardEvent('copy', focusedCell(grid));
      expect(event.clipboardData?.getData('text/plain')).to.equal('-1234.5');
      for (const bad of [null, 5, 'raw', []]) grid.clipboardOptions = bad as never;
      expect(grid.clipboardOptions.values).to.equal('formatted');
    } finally {
      clipboard.restore();
    }
  });

  it('copies and exports all of a long text, not the cut the cell shows', async () => {
    const long = 'x'.repeat(5000);
    const grid = await mount({
      columns: [{ id: 'a' }, { id: 'n', type: 'number' }],
      data: [{ a: long, n: 1 }],
    });
    expect(grid.getCellElement(0, 'a')?.textContent?.length).to.equal(2001);
    grid.focusCell(0, 'a');
    const event = clipboardEvent('copy', focusedCell(grid));
    expect(event.clipboardData?.getData('text/plain')).to.equal(long);
    expect(await (await grid.exportCsv({ values: 'formatted', headers: false })).text()).to.equal(
      `${long},1\r\n`,
    );
  });

  it('copies several ranges one under the other', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(20), rowId: 'id' });
    grid.ranges = [
      { startRow: 1, endRow: 2, startColumn: 'id', endColumn: 'name' },
      { startRow: 7, endRow: 7, startColumn: 'city', endColumn: 'city' },
    ];
    grid.focusCell(1, 'id');
    const event = clipboardEvent('copy', focusedCell(grid));
    const rows = people(20);
    expect(event.clipboardData?.getData('text/plain')).to.equal(
      [`p1\t${rows[1].name ?? ''}`, `p2\t${rows[2].name ?? ''}`, rows[7].city].join('\n'),
    );
  });

  it('still returns the text when the browser refuses the clipboard', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(5), rowId: 'id' });
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'id' }];
    const refused = fakeClipboard('refuse');
    try {
      const copied = nextEvent<AeGridCopyEventDetail>(grid, 'ae-grid-copy');
      const result = await grid.copy();
      expect(result).to.deep.equal({
        text: 'p0\np1',
        rowCount: 2,
        columnCount: 1,
        cellCount: 2,
        written: false,
        truncated: false,
      });
      expect((await copied).detail).to.deep.include({ written: false, source: 'api' });
      expect(live()).to.equal('Copy failed: the browser did not allow access to the clipboard');
      // Both ways of writing were tried.
      expect(refused.written.calls).to.equal(2);
    } finally {
      refused.restore();
    }
    // Falls back to plain text when rich content is refused.
    const textOnly = fakeClipboard('text-only');
    try {
      const result = await grid.copy();
      expect(result.written).to.equal(true);
      expect(textOnly.written.text).to.equal('p0\np1');
    } finally {
      textOnly.restore();
    }
    // No clipboard at all (an insecure context).
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    try {
      expect((await grid.copy()).written).to.equal(false);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
    // Nothing selected and no active data cell: nothing to copy.
    grid.ranges = [];
    grid.focusCell(-1, 'id');
    expect(await grid.copy()).to.deep.include({ text: '', cellCount: 0, written: false });
  });

  it('copies 1,000,000 rows by 5 columns in slices without freezing the page', async function () {
    this.timeout(120000);
    const { data, columns } = columnar(1_000_000, 5);
    const grid = await mount({ data, columns });
    grid.focusCell(0, 'c0');
    grid.ranges = [{ startRow: 0, endRow: 999_999, startColumn: 'c0', endColumn: 'c4' }];
    const clipboard = fakeClipboard('ok');
    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    const progress: number[] = [];
    grid.addEventListener('ae-grid-export-progress', (event) =>
      progress.push((event as CustomEvent).detail.rowsDone),
    );
    try {
      // Through the copy event, as Ctrl+C does: too large to build inside the event.
      const copied = nextEvent<AeGridCopyEventDetail>(grid, 'ae-grid-copy');
      const event = clipboardEvent('copy', focusedCell(grid));
      expect(event.defaultPrevented).to.equal(true);
      expect(event.clipboardData?.getData('text/plain')).to.equal('');
      // The clipboard was asked inside the event, before the text existed.
      expect(clipboard.written.calls).to.equal(1);
      expect(live()).to.equal('Copying 1,000,000 rows…');
      const detail = (await copied).detail;
      clearInterval(timer);
      expect(detail).to.deep.equal({
        rowCount: 1_000_000,
        columnCount: 5,
        cellCount: 5_000_000,
        written: true,
        truncated: false,
        source: 'user',
      });
      // Timers kept firing while the copy ran, and progress was reported.
      expect(ticks).to.be.greaterThan(10);
      expect(progress.length).to.be.greaterThan(2);
      expect(progress[progress.length - 1]).to.be.lessThan(1_000_001);

      const text = clipboard.written.text as string;
      expect(clipboard.written.html, 'no HTML for a copy this large').to.equal(null);
      const cols = data.columns as Record<string, Float64Array>;
      const line = (i: number) => [0, 1, 2, 3, 4].map((c) => String(cols[`c${c}`][i])).join('\t');
      const lines = text.split('\n');
      expect(lines.length).to.equal(1_000_000);
      for (const i of [0, 1, 4999, 500_000, 999_998, 999_999]) expect(lines[i]).to.equal(line(i));
      expect(live()).to.equal('Copied 1,000,000 rows and 5 columns');
    } finally {
      clearInterval(timer);
      clipboard.restore();
    }
  });
});

describe('ae-grid clipboard: paste', () => {
  const columns = [
    { id: 'id' },
    { id: 'name' },
    { id: 'amount', type: 'number' as const },
    { id: 'joined', type: 'date' as const },
    {
      id: 'active',
      type: 'boolean' as const,
      format: { kind: 'boolean' as const, trueText: 'Ja', falseText: 'Nein' },
    },
  ];
  const rows = () => [
    { id: 'a', name: 'Ada', amount: 1, joined: '2024-01-01', active: true },
    { id: 'b', name: 'Bob', amount: 2, joined: '2024-01-02', active: false },
    { id: 'c', name: 'Cy', amount: 3, joined: '2024-01-03', active: null },
    { id: 'd', name: 'Di', amount: 4, joined: '2024-01-04', active: true },
  ];

  it('turns pasted text into typed changes and does not touch the data', async () => {
    const data = rows();
    const before = JSON.stringify(data);
    const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
    grid.focusCell(1, 'name');
    const pasted = nextEvent<AeGridPasteEventDetail>(grid, 'ae-grid-paste');
    const event = clipboardEvent(
      'paste',
      focusedCell(grid),
      'Zed\t1,234.5\t3/5/2024\tyes\r\nYan\t(7)\t2024-12-31\tNein\r\n',
    );
    expect(event.defaultPrevented).to.equal(true);
    const detail = (await pasted).detail;
    expect(detail.changes).to.deep.equal([
      { rowId: 'b', rowIndex: 1, columnId: 'name', value: 'Zed', text: 'Zed' },
      { rowId: 'b', rowIndex: 1, columnId: 'amount', value: 1234.5, text: '1,234.5' },
      { rowId: 'b', rowIndex: 1, columnId: 'joined', value: '2024-03-05', text: '3/5/2024' },
      { rowId: 'b', rowIndex: 1, columnId: 'active', value: true, text: 'yes' },
      { rowId: 'c', rowIndex: 2, columnId: 'name', value: 'Yan', text: 'Yan' },
      { rowId: 'c', rowIndex: 2, columnId: 'amount', value: -7, text: '(7)' },
      { rowId: 'c', rowIndex: 2, columnId: 'joined', value: '2024-12-31', text: '2024-12-31' },
      { rowId: 'c', rowIndex: 2, columnId: 'active', value: false, text: 'Nein' },
    ]);
    expect(detail.rejected).to.deep.equal([]);
    expect(detail.range).to.deep.equal({
      startRow: 1,
      endRow: 2,
      startColumn: 'name',
      endColumn: 'active',
    });
    expect(detail).to.deep.include({ truncated: false, source: 'user' });
    // The grid changes nothing itself.
    expect(JSON.stringify(data)).to.equal(before);
    expect(grid.getCellElement(1, 'name')?.textContent).to.equal('Bob');
    // The pasted rectangle becomes the range.
    expect(grid.ranges).to.deep.equal([detail.range]);
  });

  it('reports cells that are not values of the column type', async () => {
    const grid = await mount({ columns, data: rows(), rowId: 'id', locale: 'en-US' });
    grid.focusCell(0, 'amount');
    const detail = grid.paste(
      'abc\t31/31/2024\tmaybe\n\t\t\n1,5\t2024-02-30\t1',
    ) as AeGridPasteEventDetail;
    expect(detail.source).to.equal('api');
    expect(detail.rejected).to.deep.equal([
      { rowId: 'a', rowIndex: 0, columnId: 'amount', text: 'abc', reason: 'not-a-number' },
      { rowId: 'a', rowIndex: 0, columnId: 'joined', text: '31/31/2024', reason: 'not-a-date' },
      { rowId: 'a', rowIndex: 0, columnId: 'active', text: 'maybe', reason: 'not-a-boolean' },
      { rowId: 'c', rowIndex: 2, columnId: 'amount', text: '1,5', reason: 'not-a-number' },
      { rowId: 'c', rowIndex: 2, columnId: 'joined', text: '2024-02-30', reason: 'not-a-date' },
    ]);
    // Empty text clears a typed cell; valid cells of the same paste are kept.
    expect(detail.changes).to.deep.equal([
      { rowId: 'b', rowIndex: 1, columnId: 'amount', value: null, text: '' },
      { rowId: 'b', rowIndex: 1, columnId: 'joined', value: null, text: '' },
      { rowId: 'b', rowIndex: 1, columnId: 'active', value: null, text: '' },
      { rowId: 'c', rowIndex: 2, columnId: 'active', value: true, text: '1' },
    ]);
    expect(live()).to.equal('5 pasted values do not fit the column and were skipped');
  });

  it('reads numbers and dates the way the locale writes them', async () => {
    const parse = async (locale: string, texts: string[], column = 'amount') => {
      const data = [...rows(), ...rows(), ...rows()].map((row, i) => ({ ...row, id: `r${i}` }));
      const grid = await mount({ columns, data, rowId: 'id', locale });
      grid.focusCell(0, column);
      const detail = grid.paste(texts.join('\n')) as AeGridPasteEventDetail;
      return texts.map((text, index) => {
        const change = detail.changes.find((entry) => entry.rowIndex === index);
        return change ? change.value : `rejected:${text}`;
      });
    };
    expect(
      await parse('en-US', ['1,234,567.25', '-0.5', '$12', '50%', '1e3', '+7', '−3', '12,34']),
    ).to.deep.equal([1234567.25, -0.5, 12, 0.5, 1000, 7, -3, 'rejected:12,34']);
    expect(await parse('de-DE', ['1.234.567,25', '-0,5', '12 €', '1234.5'])).to.deep.equal([
      1234567.25, -0.5, 12, 1234.5,
    ]);
    expect(await parse('fr-FR', ['1 234,5', '1\u202f234,5', '12,5 %'])).to.deep.equal([
      1234.5, 1234.5, 0.125,
    ]);
    expect(await parse('en-IN', ['12,34,567.5'])).to.deep.equal([1234567.5]);
    expect(await parse('ar-EG', ['١٢٣٤٫٥'])).to.deep.equal([1234.5]);
    // Integers too large for a double stay exact, as text.
    expect(await parse('en-US', ['12345678901234567890'])).to.deep.equal(['12345678901234567890']);

    expect(
      await parse(
        'en-US',
        ['3/5/2024', '12/31/99', 'Mar 5, 2024', '2024-03-05T10:20:30Z'],
        'joined',
      ),
    ).to.deep.equal(['2024-03-05', '1999-12-31', '2024-03-05', '2024-03-05T10:20:30Z']);
    expect(
      await parse('de-DE', ['5.3.2024', '05.03.2024 14:30', '2024-03-05'], 'joined'),
    ).to.deep.equal(['2024-03-05', '2024-03-05T14:30:00', '2024-03-05']);
    expect(await parse('en-GB', ['5/3/2024', '31/12/2024'], 'joined')).to.deep.equal([
      '2024-03-05',
      '2024-12-31',
    ]);

    // A date keeps the representation the cell already has.
    const epochs = await mount({
      columns: [{ id: 'when', type: 'date' as const }],
      data: [{ when: 0 }, { when: new Date(0) }, { when: null }],
      locale: 'en-US',
    });
    epochs.focusCell(0, 'when');
    const values = (
      epochs.paste('2024-03-05\n2024-03-05\n2024-03-05') as AeGridPasteEventDetail
    ).changes.map((change) => change.value);
    expect(values[0]).to.equal(Date.UTC(2024, 2, 5));
    expect(values[1]).to.be.instanceOf(Date);
    expect((values[1] as Date).getTime()).to.equal(Date.UTC(2024, 2, 5));
    expect(values[2]).to.equal('2024-03-05');
  });

  it('fills a larger selection with repeats of the block, like a spreadsheet', async () => {
    const grid = await mount({ columns, data: rows(), rowId: 'id', locale: 'en-US' });
    const cellsOf = (detail: AeGridPasteEventDetail | null) =>
      (detail as AeGridPasteEventDetail).changes.map(
        (change) => `${change.rowIndex}:${change.columnId}=${String(change.value)}`,
      );
    // One value into a 3 x 2 selection.
    grid.ranges = [{ startRow: 0, endRow: 2, startColumn: 'id', endColumn: 'name' }];
    expect(cellsOf(grid.paste('x'))).to.deep.equal([
      '0:id=x',
      '0:name=x',
      '1:id=x',
      '1:name=x',
      '2:id=x',
      '2:name=x',
    ]);
    // A 2 x 1 block into a 4 x 2 selection: repeated down and across.
    grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'id', endColumn: 'name' }];
    expect(cellsOf(grid.paste('p\nq'))).to.deep.equal([
      '0:id=p',
      '0:name=p',
      '1:id=q',
      '1:name=q',
      '2:id=p',
      '2:name=p',
      '3:id=q',
      '3:name=q',
    ]);
    // A selection that is not a whole multiple gets the block once, from its top left.
    grid.ranges = [{ startRow: 0, endRow: 2, startColumn: 'id', endColumn: 'id' }];
    const once = grid.paste('p\tq\nr\ts') as AeGridPasteEventDetail;
    expect(cellsOf(once)).to.deep.equal(['0:id=p', '0:name=q', '1:id=r', '1:name=s']);
    expect(once.range).to.deep.equal({
      startRow: 0,
      endRow: 1,
      startColumn: 'id',
      endColumn: 'name',
    });
    // The block is cut at the edges of the grid.
    grid.ranges = [];
    grid.focusCell(3, 'joined');
    const cut = grid.paste(
      '2024-05-05\tja\textra\n2024-06-06\tnein\textra',
    ) as AeGridPasteEventDetail;
    expect(cellsOf(cut)).to.deep.equal(['3:joined=2024-05-05', '3:active=true']);
    expect(cut.range).to.deep.equal({
      startRow: 3,
      endRow: 3,
      startColumn: 'joined',
      endColumn: 'active',
    });
    // Short lines leave the cells beyond their end alone.
    grid.ranges = [];
    grid.focusCell(0, 'id');
    expect(cellsOf(grid.paste('a\tb\nc'))).to.deep.equal(['0:id=a', '0:name=b', '1:id=c']);
  });

  it('parses quoted fields and comma-separated text with quotes', async () => {
    const grid = await mount({
      columns: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      data: Array.from({ length: 6 }, () => ({})),
    });
    const values = (text: string, options?: { delimiter: 'auto' | ',' | ';' | '\t' }) => {
      grid.ranges = [];
      grid.focusCell(0, 'a');
      const detail = grid.paste(text, options);
      const out: string[][] = [];
      for (const change of (detail as AeGridPasteEventDetail).changes) {
        (out[change.rowIndex] ??= []).push(change.value as string);
      }
      return out;
    };
    expect(values('"a\tb"\t"say ""hi"""\t"two\nlines"\nx\t\tz')).to.deep.equal([
      ['a\tb', 'say "hi"', 'two\nlines'],
      ['x', '', 'z'],
    ]);
    // Prose with commas is one cell; quoted comma-separated fields are split.
    expect(values('Hello, world')).to.deep.equal([['Hello, world']]);
    expect(values('"Doe, Jane",42,"x ""y"""\r\n"Roe, Rick",7,z')).to.deep.equal([
      ['Doe, Jane', '42', 'x "y"'],
      ['Roe, Rick', '7', 'z'],
    ]);
    expect(values('a;b;c', { delimiter: ';' })).to.deep.equal([['a', 'b', 'c']]);
    expect(values('a,b', { delimiter: ',' })).to.deep.equal([['a', 'b']]);
    expect(values('a,b', { delimiter: 'nope' as never })).to.deep.equal([['a,b']]);
    // Mixed line endings, an unterminated quote and a trailing line break.
    expect(values('a\rb\r\nc\n')).to.deep.equal([['a'], ['b'], ['c']]);
    expect(values('"open\tend')).to.deep.equal([['open\tend']]);
    for (const nothing of ['', null, undefined, 5, {}]) {
      expect(grid.paste(nothing as never), String(nothing)).to.equal(null);
    }
  });

  it('can be canceled, and leaves applying the changes to the listener', async () => {
    const data = rows();
    const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
    grid.focusCell(0, 'id');
    grid.addEventListener('ae-grid-paste', (event) => event.preventDefault(), { once: true });
    const canceled = grid.paste('x\ty\nz\tw') as AeGridPasteEventDetail;
    expect(canceled.changes.length).to.equal(4);
    expect(grid.ranges, 'a canceled paste selects nothing').to.deep.equal([]);

    // What a listener does with the changes: the field names are those of an edit.
    const byId = new Map(data.map((row) => [row.id, row as Record<string, unknown>]));
    grid.addEventListener('ae-grid-paste', (event) => {
      const changes: AeGridPasteChange[] = (event as CustomEvent<AeGridPasteEventDetail>).detail
        .changes;
      for (const { rowId, columnId, value } of changes) {
        (byId.get(rowId as string) as Record<string, unknown>)[columnId] = value;
      }
      grid.data = [...data];
    });
    grid.focusCell(1, 'name');
    grid.paste('Zed\t99');
    await grid.whenIdle();
    expect(grid.getCellElement(1, 'name')?.textContent).to.equal('Zed');
    expect(grid.getCellElement(1, 'amount')?.textContent).to.equal('99');
    expect(data[1]).to.deep.include({ name: 'Zed', amount: 99 });
    // No header row target: nothing happens.
    grid.focusCell(-1, 'id');
    grid.ranges = [];
    expect(grid.paste('x')).to.equal(null);
  });

  it('bounds the work of a paste into a huge selection', async function () {
    this.timeout(60000);
    const grid = await mount(columnar(1_000_000, 5));
    grid.focusCell(0, 'c0');
    grid.ranges = [{ startRow: 0, endRow: 999_999, startColumn: 'c0', endColumn: 'c4' }];
    const detail = grid.paste('7') as AeGridPasteEventDetail;
    expect(detail.truncated).to.equal(true);
    expect(detail.changes.length).to.equal(200_000);
    expect(detail.changes[199_999]).to.deep.equal({
      rowId: 39_999,
      rowIndex: 39_999,
      columnId: 'c4',
      value: 7,
      text: '7',
    });
    expect(detail.range).to.deep.equal({
      startRow: 0,
      endRow: 39_999,
      startColumn: 'c0',
      endColumn: 'c4',
    });
    expect(live()).to.equal('Paste was limited to 200,000 cells');
    // A huge clipboard is cut the same way.
    grid.ranges = [];
    grid.focusCell(10, 'c1');
    const big = grid.paste(Array.from({ length: 300_000 }, (_, i) => String(i)).join('\n'));
    expect(big?.truncated).to.equal(true);
    expect(big?.changes.length).to.equal(200_000);
    expect(big?.changes[199_999]).to.deep.include({ rowIndex: 200_009, value: 199_999 });
  });
});
