import { expect } from '@open-wc/testing';
import { mount, root } from './helpers';

/** Replace the browser clipboard for one test, recording what is written. */
function fakeClipboard() {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
  const written: { text: string | null; html: string | null } = { text: null, html: null };
  const fake = {
    async write(items: ClipboardItem[]) {
      const item = items[0];
      written.text = await (await item.getType('text/plain')).text();
      written.html = await (await item.getType('text/html')).text();
    },
    async writeText(text: string) {
      written.text = text;
      written.html = null;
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

/** Fields of delimited text, with quoted fields read back. Records end with LF or CR LF. */
function fields(text: string, delimiter: string): string[][] {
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
}

/**
 * The first cell of every row of the HTML flavour, as it is written. The string itself is read,
 * not a parsed document: an HTML parser drops or rewrites some control characters, and what a
 * spreadsheet does with them is the question.
 */
const htmlFirstCells = (html: string, tag: 'td' | 'th' = 'td'): string[] =>
  html
    .split(`<tr><${tag}>`)
    .slice(1)
    .map((row) => row.slice(0, row.indexOf(`</${tag}>`)));

/** A line break inside a cell is written as an element in the HTML flavour. */
const asHtml = (text: string) => text.replace(/\r\n|\r|\n/g, '<br>');

describe('ae-grid fixes: formula guard behind any character a spreadsheet may drop', () => {
  /**
   * Every character that a program reading a cell may drop or not show, taken from the Unicode
   * properties of all code points: controls, format characters (the byte order mark and the
   * zero-width characters are among them), separators, white space and the characters marked as
   * ignorable by default. Lone surrogates are left out: a Blob cannot hold them.
   */
  function droppable(pattern: RegExp): string[] {
    const found: string[] = [];
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const ch = String.fromCodePoint(code);
      if (pattern.test(ch)) found.push(ch);
    }
    return found;
  }

  const starts = ['=', '+', '-', '@'];
  const everything = droppable(
    /[\p{Cc}\p{Cf}\p{Z}\p{White_Space}\p{Default_Ignorable_Code_Point}]/u,
  );
  const common = droppable(/[\p{Cc}\p{Cf}\p{Z}\p{White_Space}]/u);

  /** Several of them in a row, of different kinds, chosen by a fixed sequence. */
  function runs(count: number): string[] {
    const out: string[] = [];
    let seed = 12345;
    const next = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed;
    };
    for (let i = 0; i < count; i += 1) {
      let run = '';
      for (let k = 2 + (next() % 4); k > 0; k -= 1) run += everything[next() % everything.length];
      // A tab or a carriage return in front is a case of its own (see `plain` below).
      out.push(run.replace(/^[\t\r]+/, ' '));
    }
    return out;
  }

  /** Text cells: what must be prefixed, then what must be left alone. */
  function cases(prefixes: string[]) {
    const risky = prefixes.flatMap((prefix) => starts.map((start) => `${prefix}${start}1+1`));
    // The same characters in front of ordinary text change nothing (a tab or a carriage return
    // in front is always prefixed, whatever follows).
    const plain = prefixes
      .filter((prefix) => !/^[\t\r]/.test(prefix))
      .map((prefix) => `${prefix}a=1+1`);
    return {
      texts: [...risky, ...plain],
      guarded: [...risky.map((text) => `'${text}`), ...plain],
    };
  }

  const columns = [
    { id: 'text', header: '\u001f=HEAD()', editable: true },
    { id: 'n', header: 'N', type: 'number' as const },
  ];
  const guardedHeader = "'\u001f=HEAD()";

  it('has the generated characters to test with', () => {
    // The set is not a list in this file: it must hold the kinds the guard is about.
    for (const ch of ['\u0000', '\u001f', '\u007f', '\u0085', '\u00ad', '\u200b', '\ufeff']) {
      expect(everything.includes(ch), `U+${ch.charCodeAt(0).toString(16)}`).to.equal(true);
    }
    expect(everything.includes('\u{e0001}')).to.equal(true);
    expect(everything.length).to.be.greaterThan(4000);
    expect(common.length).to.be.greaterThan(200);
  });

  it('prefixes them in the plain-text and HTML flavours of a copy, by method and by event', async () => {
    const { texts, guarded } = cases([...everything, ...runs(200)]);
    const grid = await mount({
      columns,
      data: texts.map((text) => ({ text, n: -5 })),
      locale: 'en-US',
    });
    const clipboard = fakeClipboard();
    try {
      grid.ranges = [
        { startRow: 0, endRow: texts.length - 1, startColumn: 'text', endColumn: 'n' },
      ];
      const copied = await grid.copy({ headers: true, guardFormulas: true });
      expect(copied.written).to.equal(true);
      const rows = fields(copied.text, '\t');
      expect(rows[0][0], 'header, plain text').to.equal(guardedHeader);
      expect(rows.slice(1).map((row) => row[0])).to.deep.equal(guarded);
      // A number is never prefixed.
      expect(new Set(rows.slice(1).map((row) => row[1]))).to.deep.equal(new Set(['-5']));
      const html = clipboard.written.html as string;
      expect(htmlFirstCells(html, 'th'), 'header, HTML').to.deep.equal([guardedHeader]);
      expect(htmlFirstCells(html)).to.deep.equal(guarded.map(asHtml));

      // Ctrl/⌘+C: the browser's own copy event.
      grid.clipboardOptions = { guardFormulas: true };
      grid.focusCell(0, 'text');
      const data = new DataTransfer();
      const event = new ClipboardEvent('copy', {
        clipboardData: data,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      (root(grid).activeElement as HTMLElement).dispatchEvent(event);
      expect(event.defaultPrevented).to.equal(true);
      expect(htmlFirstCells(data.getData('text/html'))).to.deep.equal(guarded.map(asHtml));
      expect(fields(data.getData('text/plain'), '\t').map((row) => row[0])).to.deep.equal(guarded);

      // Without the guard the text is copied as it is.
      const open = await grid.copy({ guardFormulas: false });
      expect(fields(open.text, '\t').map((row) => row[0])).to.deep.equal(texts);
    } finally {
      clipboard.restore();
    }
  });

  it('prefixes them in a cut', async () => {
    const { texts, guarded } = cases([...common, ...runs(50)]);
    const grid = await mount({
      columns,
      data: texts.map((text) => ({ text, n: -5 })),
      editMode: 'apply',
    });
    const clipboard = fakeClipboard();
    try {
      grid.ranges = [
        { startRow: 0, endRow: texts.length - 1, startColumn: 'text', endColumn: 'text' },
      ];
      const cut = await grid.cut({ guardFormulas: true });
      expect(cut.written).to.equal(true);
      expect(fields(cut.text, '\t').map((row) => row[0])).to.deep.equal(guarded);
      expect(htmlFirstCells(clipboard.written.html as string)).to.deep.equal(guarded.map(asHtml));
      expect(cut.cleared).to.equal(texts.length);
    } finally {
      clipboard.restore();
    }
  });

  it('prefixes them in CSV and tab-separated exports, formatted and raw', async () => {
    const { texts, guarded } = cases([...everything, ...runs(200)]);
    const grid = await mount({ columns, data: texts.map((text) => ({ text, n: -5 })) });
    for (const delimiter of [',', '\t', ';'] as const) {
      for (const values of ['formatted', 'raw'] as const) {
        const what = `${JSON.stringify(delimiter)} ${values}`;
        const file = await grid.exportCsv({ delimiter, values, bom: false });
        const rows = fields(await file.text(), delimiter);
        expect(rows[0][0], what).to.equal(guardedHeader);
        const body = rows.slice(1, texts.length + 1);
        expect(
          body.map((row) => row[0]),
          what,
        ).to.deep.equal(guarded);
        expect(new Set(body.map((row) => row[1])), what).to.deep.equal(new Set(['-5']));
      }
    }
    const open = await grid.exportCsv({ guardFormulas: false, bom: false, headers: false });
    expect(
      fields(await open.text(), ',')
        .slice(0, texts.length)
        .map((row) => row[0]),
    ).to.deep.equal(texts);
  });

  it('needs no prefix in XLSX: every such text is a string cell, never a formula', async () => {
    const { texts } = cases([...common, ...runs(50)]);
    const grid = await mount({ columns, data: texts.map((text) => ({ text, n: -5 })) });
    // Stored without compression, so the worksheet can be read out of the file as it is.
    const file = await grid.exportXlsx({ compress: false, headers: false });
    const bytes = new TextDecoder().decode(await file.arrayBuffer());
    const sheet = bytes.slice(bytes.indexOf('<sheetData>'), bytes.indexOf('</sheetData>'));
    expect(sheet.length).to.be.greaterThan(0);
    const cellsOf = (pattern: RegExp) => (sheet.match(pattern) ?? []).length;
    expect(cellsOf(/<c r="A\d+"[^>]* t="inlineStr"/g), 'text cells').to.equal(texts.length);
    expect(cellsOf(/<c r="A\d+"/g), 'cells of the text column').to.equal(texts.length);
    expect(cellsOf(/<f[ >/]/g), 'formula elements').to.equal(0);
  });

  it('prefixes a compatibility form of a formula character, and leaves other symbols alone', async () => {
    // Full-width and small forms are the same characters to a program that normalizes its input.
    const forms = ['\uff1d', '\uff0b', '\uff0d', '\uff20', '\ufe66', '\ufe62', '\ufe63', '\ufe6b'];
    const risky = forms.flatMap((form) => [`${form}1+1`, ` \u200b${form}1+1`]);
    const plain = ['\u22121', '\u20131', '\u00b11', '#1', '\u00e9=1', '\u4e00=1', '\u2260 1'];
    const texts = [...risky, ...plain];
    const guarded = [...risky.map((text) => `'${text}`), ...plain];
    const grid = await mount({ columns, data: texts.map((text) => ({ text, n: -5 })) });
    const clipboard = fakeClipboard();
    try {
      grid.ranges = [
        { startRow: 0, endRow: texts.length - 1, startColumn: 'text', endColumn: 'text' },
      ];
      const copied = await grid.copy({ guardFormulas: true });
      expect(fields(copied.text, '\t').map((row) => row[0])).to.deep.equal(guarded);
      expect(htmlFirstCells(clipboard.written.html as string)).to.deep.equal(guarded);
      const csv = await grid.exportCsv({ bom: false, headers: false });
      expect(
        fields(await csv.text(), ',')
          .slice(0, texts.length)
          .map((row) => row[0]),
      ).to.deep.equal(guarded);
    } finally {
      clipboard.restore();
    }
  });
});
