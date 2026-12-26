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

describe('ae-grid fixes: the id index is built in slices, not inside the first lookup', () => {
  const columns = [
    { id: 'name', header: 'Name', editable: true },
    { id: 'qty', header: 'Qty', type: 'number' as const, editable: true },
  ];

  interface Row {
    id?: unknown;
    name: string;
    qty: number;
  }

  /**
   * Row objects whose id is read through a getter that counts the reads and takes a moment (at
   * least `cost` ms each), so that reading every id is work that takes several slices, and the
   * test can tell reading ids from doing nothing.
   */
  function counted(count: number, cost: number, idOf: (index: number) => unknown) {
    const state = { reads: 0 };
    const rows: Row[] = [];
    for (let i = 0; i < count; i += 1) {
      const row: Row = { name: `n${i}`, qty: i };
      Object.defineProperty(row, 'id', {
        enumerable: true,
        get() {
          state.reads += 1;
          if (cost > 0) {
            const end = performance.now() + cost;
            while (performance.now() < end);
          }
          return idOf(i);
        },
      });
      rows.push(row);
    }
    return { rows, state };
  }

  /** Call `seen` in every task until `done()` or the time is up; resolves to whether it was done. */
  function everyTask(seen: () => void, done: () => boolean, limit = 10000): Promise<boolean> {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      const start = performance.now();
      channel.port1.onmessage = () => {
        seen();
        if (done() || performance.now() - start > limit) {
          channel.port1.close();
          resolve(done());
        } else channel.port2.postMessage(0);
      };
      channel.port2.postMessage(0);
    });
  }

  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('the first applyEdits() by row id reads no more ids than it needs; the rest is read in later tasks', async () => {
    const count = 4000;
    const { rows, state } = counted(count, 0.02, (i) => `r${i}`);
    const grid = await mount({ columns, data: rows, rowId: 'id', editMode: 'apply' });
    const before = state.reads;
    const result = grid.applyEdits([{ rowId: 'r0', columnId: 'qty', value: 99 }]);
    const inCall = state.reads - before;
    expect(result).to.deep.equal({ applied: 1, rejected: [] });
    expect(rows[0].qty).to.equal(99);
    // Before, the call read the id of every row to build the index.
    expect(inCall).to.be.below(count / 10);

    // The index is then built without being asked again, a slice per task: other tasks run in
    // between and see it part done.
    const partial = new Set<number>();
    const complete = await everyTask(
      () => {
        const read = state.reads - before;
        if (read > inCall && read < count) partial.add(read);
      },
      () => state.reads - before >= count,
    );
    expect(complete, 'every id was read in the end').to.equal(true);
    expect(partial.size, 'tasks that ran while the index was part done').to.be.at.least(2);

    // With the index complete, a lookup reads next to nothing, also for an id no row has.
    await grid.whenIdle();
    const settled = state.reads;
    const later = grid.applyEdits([
      { rowId: `r${count - 1}`, columnId: 'qty', value: 7 },
      { rowId: 'nobody', columnId: 'qty', value: 7 },
    ]);
    expect(later.applied).to.equal(1);
    expect(later.rejected).to.deep.equal([
      { rowId: 'nobody', columnId: 'qty', reason: 'unknown-row' },
    ]);
    expect(rows[count - 1].qty).to.equal(7);
    expect(state.reads - settled).to.be.below(count / 10);
  });

  it('indexes the ids of a large source ahead of the first lookup, when the page is idle', async () => {
    const count = 24000;
    const { rows, state } = counted(count, 0, (i) => `r${i}`);
    const grid = await mount({ columns, data: rows, rowId: 'id', editMode: 'apply' });
    const before = state.reads;
    // Nothing asks for a row by its id, and still every id is read, in tasks of its own.
    const prepared = await everyTask(
      () => {},
      () => state.reads - before >= count,
      5000,
    );
    expect(prepared, 'every id was read without a lookup').to.equal(true);
    await nextTask();
    const settled = state.reads;
    const result = grid.applyEdits([
      { rowId: `r${count - 1}`, columnId: 'qty', value: -1 },
      { rowId: 'r12000', columnId: 'qty', value: -2 },
      { rowId: 'nobody', columnId: 'qty', value: -3 },
    ]);
    expect(result.applied).to.equal(2);
    expect(result.rejected.map((entry) => entry.rowId)).to.deep.equal(['nobody']);
    expect([rows[count - 1].qty, rows[12000].qty]).to.deep.equal([-1, -2]);
    // The first lookup finds the index complete and reads next to no ids.
    expect(state.reads - settled).to.be.below(100);
  });

  it('finds the same rows at every stage of the build: first row with an id, ids that are indices, unknown ids', async () => {
    const count = 1200;
    // Duplicated ids (the first row with an id has it), rows without a usable id (their id is
    // their index), a number and a text that read the same, and ordinary ids.
    const idOf = (i: number): unknown => {
      if (i === 10 || i === count - 5) return 'dup';
      if (i === 7 || i === 900) return null;
      if (i === 100) return 3;
      if (i === 101) return '3';
      if (i === 400 || i === 20) return 12.5;
      return `r${i}`;
    };
    const { rows, state } = counted(count, 0.02, idOf);
    const grid = await mount({ columns, data: rows, rowId: 'id', editMode: 'apply' });
    // The reference: the first row whose id (or, without one, whose index) is the id asked for.
    const idAt = (i: number) => {
      const id = idOf(i);
      return typeof id === 'string' || typeof id === 'number' ? id : i;
    };
    const expected = (id: unknown) => {
      if (typeof id !== 'string' && typeof id !== 'number') return -1;
      for (let i = 0; i < count; i += 1) if (idAt(i) === id) return i;
      return -1;
    };
    const asked: unknown[] = [
      'dup',
      7,
      900,
      3,
      '3',
      12.5,
      'r0',
      `r${count - 1}`,
      'r600',
      'r601',
      'nobody',
      -1,
      count,
      null,
      Number.NaN,
      { id: 'r1' },
      'r10',
      `r${count - 5}`,
    ];
    // Values no row starts with.
    let value = 1_000_000;
    let rounds = 0;
    const check = (ids: unknown[]) => {
      value += 1;
      const result = grid.applyEdits(ids.map((rowId) => ({ rowId, columnId: 'qty', value })));
      const rejected: unknown[] = [];
      const written = new Set<number>();
      for (const id of ids) {
        const index = expected(id);
        if (index < 0) rejected.push(id);
        else written.add(index);
      }
      expect(
        result.rejected.map((entry) => entry.rowId),
        `rejected, round ${rounds}`,
      ).to.deep.equal(rejected);
      expect(result.applied, `applied, round ${rounds}`).to.equal(written.size);
      for (let i = 0; i < count; i += 1) {
        if (written.has(i) !== (rows[i].qty === value)) {
          expect.fail(`round ${rounds}: row ${i} ${written.has(i) ? 'was not' : 'was'} written`);
        }
      }
      rounds += 1;
    };
    const before = state.reads;
    // In the task of the first lookup, where nothing is indexed: many ids at once, one, a few.
    check(asked);
    check(['dup']);
    check([`r${count - 1}`, 'nobody', 7]);
    // While the build goes on, and after it. The reads show how far it is.
    const partial = new Set<number>();
    for (let turn = 0; turn < 400 && state.reads - before < count * 4; turn += 1) {
      await nextTask();
      partial.add(state.reads);
      check(turn % 2 === 0 ? asked : [asked[turn % asked.length]]);
    }
    await grid.whenIdle();
    await nextTask();
    check(asked);
    for (const id of asked) check([id]);
    expect(rounds).to.be.greaterThan(20);
  });

  it('selects rows and pins rows by id while the index is being built', async () => {
    const count = 1200;
    const { rows } = counted(count, 0.02, (i) => (i === 30 || i === 1100 ? 'twice' : `r${i}`));
    const grid = await mount({
      columns,
      rowId: 'id',
      selectionMode: 'multiple',
    });
    // Together with the data: the selection is the first use of the ids.
    grid.data = rows;
    grid.selectedRowIds = ['r5', 'twice', 'nobody', `r${count - 1}`, 'r700', 'r701', 'r5'];
    grid.pinnedRows = { top: ['r900', 'twice', 'gone', 'r2'] };
    await grid.whenIdle();
    expect([...grid.selectedRowIds].sort()).to.deep.equal(
      ['r5', 'twice', `r${count - 1}`, 'r700', 'r701'].sort(),
    );
    const pinned = [...root(grid).querySelectorAll('[part="pinned-top"] [role="row"]')].map(
      (row) => row.querySelector('[role="gridcell"]')?.textContent,
    );
    expect(pinned).to.deep.equal(['n900', 'n30', 'n2']);
    // Selected is the first row with the id, not the second.
    grid.scrollToRow(28);
    await grid.whenIdle();
    const twice = root(grid).querySelector('[part="body"] [role="row"][data-row-id="twice"]');
    expect(twice?.querySelector('[role="gridcell"]')?.textContent).to.equal('n30');
    expect(twice?.getAttribute('aria-selected')).to.equal('true');
    grid.selectedRowIds = [];
    expect(grid.selectedRowIds).to.deep.equal([]);
  });

  it('stops reading the rows of data that was replaced, and of a grid that left the document', async () => {
    const count = 1500;
    const first = counted(count, 0.02, (i) => `r${i}`);
    const grid = await mount({ columns, data: first.rows, rowId: 'id', editMode: 'apply' });
    const before = first.state.reads;
    expect(grid.applyEdits([{ rowId: 'r1', columnId: 'qty', value: 5 }]).applied).to.equal(1);
    const second = counted(count, 0.02, (i) => `s${i}`);
    grid.data = second.rows;
    await grid.whenIdle();
    const afterReplace = first.state.reads;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(first.state.reads, 'the replaced rows are left alone').to.equal(afterReplace);
    expect(afterReplace - before, 'their index was never completed').to.be.below(count);

    // The new data: a lookup starts its build, leaving the document pauses it, and a lookup
    // after that still answers and starts it again.
    expect(grid.applyEdits([{ rowId: 's2', columnId: 'qty', value: 6 }]).applied).to.equal(1);
    const parent = grid.parentElement as HTMLElement;
    grid.remove();
    const afterRemove = second.state.reads;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(second.state.reads, 'no reading while out of the document').to.equal(afterRemove);
    parent.append(grid);
    await grid.whenIdle();
    const base = second.state.reads;
    const result = grid.applyEdits([{ rowId: `s${count - 1}`, columnId: 'qty', value: 8 }]);
    expect(result.applied).to.equal(1);
    expect(second.rows[count - 1].qty).to.equal(8);
    const complete = await everyTask(
      () => {},
      () => second.state.reads - base >= count,
    );
    expect(complete, 'the build went on after the lookup').to.equal(true);
  });

  it('keeps finding rows when many ids share one hash', async () => {
    // Number ids that are not whole numbers are hashed from the two halves of their bits; these
    // are made so that the halves cancel out and all of them land in one chain of the table.
    const bits = new Uint32Array(2);
    const float = new Float64Array(bits.buffer);
    const ids: number[] = [];
    for (let j = 0; ids.length < 300; j += 1) {
      bits[1] = 0x40000000 + j * 977;
      bits[0] = (0x1234567 ^ Math.imul(bits[1], 0x9e3779b1)) >>> 0;
      const id = float[0];
      if (Number.isFinite(id) && !Number.isInteger(id)) ids.push(id);
    }
    expect(new Set(ids).size).to.equal(300);
    const count = 2000;
    // Every sixth row has one of them, the others ordinary ids.
    const idOf = (i: number) => (i % 6 === 0 && i / 6 < ids.length ? ids[i / 6] : `r${i}`);
    const rows = Array.from({ length: count }, (_, i) => ({ id: idOf(i), name: `n${i}`, qty: i }));
    const grid = await mount({ columns, data: rows, rowId: 'id', editMode: 'apply' });
    const rowOf = (id: number) => ids.indexOf(id) * 6;
    // One by one, then all at once, before the build has had a task; then again after it.
    for (const stage of ['before', 'after'] as const) {
      const single = grid.applyEdits([
        { rowId: ids[299], columnId: 'name', value: `one ${stage}` },
      ]);
      expect(single.applied, stage).to.equal(1);
      expect(rows[rowOf(ids[299])].name).to.equal(`one ${stage}`);
      const all = grid.applyEdits([
        ...ids.map((rowId) => ({ rowId, columnId: 'name', value: `all ${stage}` })),
        { rowId: 12.25, columnId: 'name', value: 'x' },
        { rowId: 'r1', columnId: 'name', value: `all ${stage}` },
      ]);
      expect(all.applied, stage).to.equal(ids.length + 1);
      expect(all.rejected.map((entry) => entry.rowId)).to.deep.equal([12.25]);
      for (const id of ids) {
        if (rows[rowOf(id)].name !== `all ${stage}`) expect.fail(`${stage}: row of ${id}`);
      }
      expect(rows.filter((row) => row.name === `all ${stage}`).length).to.equal(ids.length + 1);
      await new Promise((resolve) => setTimeout(resolve, 100));
      await grid.whenIdle();
    }
  });
});

describe('ae-grid fixes: the advanced filter bar in a narrow grid', () => {
  const columns = [
    { id: 'country', header: 'Country' },
    { id: 'total', header: 'Total', type: 'number' as const },
    { id: 'status', header: 'Status' },
  ];
  const data = Array.from({ length: 40 }, (_, i) => ({
    country: i % 2 ? 'Norway' : 'Peru',
    total: i * 10,
    status: i % 3 ? 'open' : '',
  }));
  const filter = {
    op: 'and' as const,
    conditions: [
      { column: 'country', kind: 'text' as const, op: 'equals' as const, value: 'Norway' },
      {
        op: 'or' as const,
        conditions: [
          { column: 'total', kind: 'number' as const, op: 'gt' as const, value: 100 },
          { column: 'status', kind: 'text' as const, op: 'blank' as const },
        ],
      },
    ],
  };

  const frames = async (grid: { whenIdle(): Promise<unknown> }) => {
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    await grid.whenIdle();
  };
  const part = (grid: Element, name: string) =>
    (grid.shadowRoot as ShadowRoot).querySelector(`[part~="${name}"]`) as HTMLElement;

  /** The bar and its parts, measured. */
  function measured(grid: Element) {
    const bar = part(grid, 'advanced-filter-bar');
    const input = part(grid, 'advanced-filter-input') as HTMLInputElement;
    const summary = part(grid, 'advanced-filter-summary');
    const buttons = [...bar.querySelectorAll<HTMLElement>('button')];
    const parts = [input, summary, ...buttons];
    const rects = parts.map((el) => el.getBoundingClientRect());
    const cell = (bar.parentElement as HTMLElement).getBoundingClientRect();
    const host = grid.getBoundingClientRect();
    let overlaps = 0;
    for (let a = 0; a < rects.length; a += 1) {
      for (let b = a + 1; b < rects.length; b += 1) {
        const x = Math.min(rects[a].right, rects[b].right) - Math.max(rects[a].left, rects[b].left);
        const y = Math.min(rects[a].bottom, rects[b].bottom) - Math.max(rects[a].top, rects[b].top);
        if (x > 0.5 && y > 0.5) overlaps += 1;
      }
    }
    return {
      bar,
      input,
      summary,
      buttons,
      rects,
      cell,
      host,
      overlaps,
      /** Parts that reach outside the bar's cell or the grid, on any side. */
      outside: rects.filter(
        (rect) =>
          rect.left < host.left - 0.5 ||
          rect.right > host.right + 0.5 ||
          rect.top < cell.top - 0.5 ||
          rect.bottom > cell.bottom + 0.5,
      ).length,
      headerTop: part(grid, 'header').getBoundingClientRect().top,
    };
  }

  for (const dir of ['ltr', 'rtl'] as const) {
    it(`gives the field a line of its own at 320 px and keeps every part whole (${dir})`, async () => {
      const grid = await mount(
        { columns, data, advancedFilterBar: true, advancedFilter: filter, dir },
        { width: 320, height: 400 },
      );
      await frames(grid);
      const narrow = measured(grid);
      // The field was about 95 px wide; it now has the width of the bar.
      expect(narrow.input.getBoundingClientRect().width).to.be.at.least(280);
      expect(narrow.overlaps, 'parts drawn over each other').to.equal(0);
      expect(narrow.outside, 'parts outside the bar').to.equal(0);
      expect(narrow.bar.scrollWidth, 'no sideways overflow').to.be.at.most(narrow.bar.clientWidth);
      // Buttons show their whole label.
      for (const button of narrow.buttons) {
        expect(button.scrollWidth, button.textContent as string).to.be.at.most(button.clientWidth);
      }
      // The summary is under the field and is read whole: it wraps, nothing of it is cut.
      const [inputRect, summaryRect] = narrow.rects;
      expect(summaryRect.top).to.be.at.least(inputRect.bottom - 0.5);
      expect(narrow.summary.textContent).to.contain('Norway');
      expect(narrow.summary.textContent).to.contain('blank');
      expect(summaryRect.height, 'more than one line').to.be.greaterThan(24);
      expect(narrow.summary.scrollWidth).to.be.at.most(narrow.summary.clientWidth);
      expect(narrow.summary.scrollHeight).to.be.at.most(narrow.summary.clientHeight + 1);
      expect(narrow.summary.title).to.equal(narrow.summary.textContent);
      // The field scrolls a text that is wider than it is; its tooltip has the expression.
      expect(narrow.input.value).to.contain('Norway');
      expect(narrow.input.title).to.equal(narrow.input.value);
      // In reading order: the field starts at the inline start of the bar.
      const barRect = narrow.bar.getBoundingClientRect();
      if (dir === 'ltr') expect(inputRect.left - barRect.left).to.be.below(12);
      else expect(barRect.right - inputRect.right).to.be.below(12);
      // The rows start under the bar, which is as tall as its lines.
      expect(narrow.cell.height).to.be.greaterThan(60);
      expect(narrow.headerTop).to.be.at.least(narrow.cell.bottom - 0.5);

      // An expression that cannot be read: the message replaces the summary, tooltip included.
      narrow.input.focus();
      narrow.input.value = '[Country] = ';
      narrow.input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await frames(grid);
      expect(narrow.input.getAttribute('aria-invalid')).to.equal('true');
      expect(narrow.summary.textContent).to.not.contain('Norway');
      expect(narrow.summary.title).to.equal(narrow.summary.textContent);
      const failed = measured(grid);
      expect(failed.overlaps).to.equal(0);
      expect(failed.outside).to.equal(0);
      narrow.input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );

      narrow.input.blur();

      // A filter too long for three lines: the summary is cut there, and the tooltip has all.
      grid.advancedFilter = {
        op: 'or',
        conditions: Array.from({ length: 12 }, (_, i) => ({
          column: 'country',
          kind: 'text' as const,
          op: 'contains' as const,
          value: `a rather long value number ${i}`,
        })),
      };
      await frames(grid);
      const long = measured(grid);
      expect(long.summary.textContent).to.contain('number 11');
      expect(long.summary.scrollHeight).to.be.greaterThan(long.summary.clientHeight + 1);
      expect(long.summary.title).to.equal(long.summary.textContent);
      expect(long.input.title).to.equal(long.input.value);
      expect(long.overlaps).to.equal(0);
      expect(long.outside).to.equal(0);
      expect(long.headerTop).to.be.at.least(long.cell.bottom - 0.5);
      grid.advancedFilter = null;
      await frames(grid);
      // No filter: the field shows its hint, which is its tooltip too.
      expect(long.input.value).to.equal('');
      expect(long.input.title).to.equal(long.input.placeholder);
      grid.advancedFilter = filter;
      await frames(grid);

      // Wide again: one line of the height it always had, the rows right under it.
      grid.style.width = '900px';
      await frames(grid);
      const wide = measured(grid);
      expect(wide.cell.height).to.be.closeTo(40, 1);
      expect(wide.overlaps).to.equal(0);
      expect(wide.outside).to.equal(0);
      expect(Math.abs(wide.rects[1].top - wide.rects[0].top)).to.be.below(wide.rects[0].height);
      expect(wide.headerTop).to.be.closeTo(wide.cell.bottom, 1);
    });
  }

  it('is accessible at 320 px, and gives the height back when the bar is turned off', async () => {
    const grid = await mount(
      { columns, data, advancedFilterBar: true, advancedFilter: filter },
      { width: 320, height: 400 },
    );
    await frames(grid);
    await expect(grid).to.be.accessible();
    const top = () =>
      part(grid, 'header').getBoundingClientRect().top - grid.getBoundingClientRect().top;
    expect(top()).to.be.greaterThan(60);
    grid.advancedFilterBar = false;
    await frames(grid);
    expect(top()).to.be.below(2);
    grid.advancedFilterBar = true;
    await frames(grid);
    expect(top()).to.be.greaterThan(60);
  });
});
