import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridNote } from '../src/index';
import { pdfLines, readPdf, unzipText } from './files';
import { mount, people } from './helpers';

const columns = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140 },
  { id: 'city', header: 'City', width: 110 },
];

const notes = (): AeGridNote[] => [
  { rowId: 'p1', columnId: 'name', text: 'Call back on Monday' },
  {
    rowId: 'p1',
    columnId: 'city',
    text: 'Moved in March',
    author: 'Dana',
    time: '2026-03-04T10:30:00Z',
  },
  { rowId: 'p3', columnId: 'id', text: '=HYPERLINK("http://x","y")', author: 'Sam' },
  { rowId: 'p4', columnId: 'name', text: 'two\nlines, "quoted" <b>&amp;</b> ]]>', author: 'Dana' },
  { rowId: 'p250', columnId: 'id', text: 'Far down' },
  { rowId: 'gone', columnId: 'id', text: 'No such row' },
];

const data = () => people(300).map((person, index) => ({ ...person, name: `Name ${index}` }));

/** Collect console warnings while `run` runs. */
async function warnings(run: () => Promise<unknown>): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await run();
  } finally {
    console.warn = original;
  }
  return seen;
}

/** The comments of a workbook: cell reference -> author and text. */
function commentsOf(files: Map<string, string>): Record<string, { author: string; text: string }> {
  const xml = files.get('xl/comments1.xml') as string;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.querySelector('parsererror'), 'comments part is well-formed').to.equal(null);
  const authors = [...doc.querySelectorAll('authors > author')].map((el) => el.textContent ?? '');
  const out: Record<string, { author: string; text: string }> = {};
  for (const comment of doc.querySelectorAll('commentList > comment')) {
    out[comment.getAttribute('ref') as string] = {
      author: authors[Number(comment.getAttribute('authorId'))],
      text: comment.querySelector('text')?.textContent ?? '',
    };
  }
  return out;
}

async function mounted(extra: Record<string, unknown> = {}): Promise<AeGrid> {
  return mount({ columns, data: data(), rowId: 'id', notes: notes(), ...extra });
}

describe('<ae-grid> notes in exports: XLSX comments', () => {
  it('writes every note as a comment on its cell, with its author', async () => {
    const grid = await mounted();
    const files = await unzipText(await grid.exportXlsx({ notes: true }));
    expect(commentsOf(files)).to.deep.equal({
      B3: { author: '', text: 'Call back on Monday' },
      C3: { author: 'Dana', text: 'Moved in March' },
      A5: { author: 'Sam', text: '=HYPERLINK("http://x","y")' },
      B6: { author: 'Dana', text: 'two\nlines, "quoted" <b>&amp;</b> ]]>' },
      A252: { author: '', text: 'Far down' },
    });
    // The parts a spreadsheet needs to show them: the drawing with one box per comment (the row
    // and column of its cell, counted from zero), the relationships, the content types.
    const vml = files.get('xl/drawings/vmlDrawing1.vml') as string;
    const drawing = new DOMParser().parseFromString(vml, 'application/xml');
    expect(drawing.querySelector('parsererror')).to.equal(null);
    const at = [...vml.matchAll(/<x:Row>(\d+)<\/x:Row><x:Column>(\d+)<\/x:Column>/g)].map(
      (match) => `${match[1]}/${match[2]}`,
    );
    expect(at).to.deep.equal(['2/1', '2/2', '4/0', '5/1', '251/0']);
    expect(vml.match(/ObjectType="Note"/g)?.length).to.equal(5);
    const rels = files.get('xl/worksheets/_rels/sheet1.xml.rels') as string;
    expect(rels).to.contain(
      'Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing1.vml"',
    );
    expect(rels).to.contain(
      'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"',
    );
    const types = files.get('[Content_Types].xml') as string;
    expect(types).to.contain(
      '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>',
    );
    expect(types).to.contain('PartName="/xl/comments1.xml"');
    const sheet = files.get('xl/worksheets/sheet1.xml') as string;
    expect(
      new DOMParser().parseFromString(sheet, 'application/xml').querySelector('parsererror'),
    ).to.equal(null);
    expect(sheet.endsWith('</sheetData><legacyDrawing r:id="rId1"/></worksheet>')).to.equal(true);
    // The cells themselves are as without notes.
    const plain = await unzipText(await grid.exportXlsx());
    expect(
      sheet.replace(/ xmlns:r="[^"]+"/, '').replace('<legacyDrawing r:id="rId1"/>', ''),
    ).to.equal(plain.get('xl/worksheets/sheet1.xml'));
    expect(
      [...plain.keys()].filter((name) => /comments|vml|sheet1\.xml\.rels/.test(name)),
    ).to.deep.equal([]);
    expect(plain.get('[Content_Types].xml')).not.to.contain('comments');
  });

  it('follows the rows and columns that are written', async () => {
    const grid = await mounted({
      view: {
        sort: [{ column: 'id', direction: 'desc' }],
        filters: { name: { kind: 'text', op: 'notEquals', value: 'Name 3' } },
        hidden: ['city'],
      },
    });
    // p1 is the last row but one of 299; the city column is not written, p3 is filtered out.
    const files = await unzipText(await grid.exportXlsx({ notes: true, headers: false }));
    const all = commentsOf(files);
    const at = (rowId: string) => {
      for (let r = 0; r < grid.rowCount; r++) {
        if ((grid.getRow(r) as { data: { id: string } }).data.id === rowId) return r + 1;
      }
      return -1;
    };
    expect(Object.keys(all).sort()).to.deep.equal(
      [`B${at('p1')}`, `B${at('p4')}`, `A${at('p250')}`].sort(),
    );
    // A range: only the notes of its cells, counted from the range's first cell.
    grid.view = { sort: [], filters: {}, hidden: [] };
    await grid.whenIdle();
    grid.ranges = [{ startRow: 1, endRow: 4, startColumn: 'name', endColumn: 'city' }];
    const ranged = commentsOf(
      await unzipText(await grid.exportXlsx({ notes: true, scope: 'range' })),
    );
    expect(Object.keys(ranged)).to.deep.equal(['A2', 'B2', 'A5']);
    // No notes at all: the parts are there and empty, and the workbook is still well-formed.
    grid.notes = [];
    await grid.whenIdle();
    const none = await unzipText(await grid.exportXlsx({ notes: true }));
    expect(commentsOf(none)).to.deep.equal({});
    expect(none.get('xl/drawings/vmlDrawing1.vml')).not.to.contain('<v:shape ');
  });
});

describe('<ae-grid> notes in exports: CSV, copy and PDF', () => {
  it('adds a notes column to CSV, guarded like every text cell', async () => {
    const grid = await mounted();
    const csv = await (await grid.exportCsv({ notes: true })).text();
    const lines = csv.split('\r\n');
    expect(lines[0]).to.equal('ID,Name,City,Notes');
    expect(lines[1]).to.equal(`p0,Name 0,${data()[0].city},`);
    expect(lines[2]).to.equal(
      `p1,Name 1,${data()[1].city},"Name: Call back on Monday\nCity: Moved in March (Dana)"`,
    );
    // The text of a note cannot start a formula: the line starts with the column's header.
    expect(lines[4]).to.equal(
      `p3,Name 3,${data()[3].city},"ID: =HYPERLINK(""http://x"",""y"") (Sam)"`,
    );
    expect(csv).to.contain('"Name: two\nlines, ""quoted"" <b>&amp;</b> ]]> (Dana)"');
    // A header that would start a formula is guarded with the rest of the cell.
    grid.columns = [{ id: 'id', header: '=ID' }, columns[1]];
    await grid.whenIdle();
    const guarded = (await (await grid.exportCsv({ notes: true })).text()).split('\r\n');
    expect(guarded[0]).to.equal("'=ID,Name,Notes");
    expect(guarded[4]).to.equal(`p3,Name 3,"'=ID: =HYPERLINK(""http://x"",""y"") (Sam)"`);
    const open = (await (await grid.exportCsv({ notes: true, guardFormulas: false })).text()).split(
      '\r\n',
    );
    expect(open[4]).to.equal(`p3,Name 3,"=ID: =HYPERLINK(""http://x"",""y"") (Sam)"`);
    // Without the option the file is as it always was.
    expect((await (await grid.exportCsv()).text()).split('\r\n')[0]).to.equal(
      '=ID,Name'.replace('=', "'="),
    );
  });

  it('adds the notes to a copy when asked, per call or as the default', async () => {
    const grid = await mounted();
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'id', endColumn: 'name' }];
    const plain = await grid.copy();
    expect(plain.text).to.equal('p0\tName 0\np1\tName 1');
    expect(plain.columnCount).to.equal(2);
    const noted = await grid.copy({ notes: true, headers: true });
    // The city column is not in the range, so its note is not either.
    expect(noted.text).to.equal(
      'ID\tName\tNotes\np0\tName 0\t\np1\tName 1\tName: Call back on Monday',
    );
    expect(noted.columnCount).to.equal(3);
    expect(noted.cellCount).to.equal(6);
    expect(grid.clipboardOptions).to.deep.equal({
      values: 'formatted',
      headers: false,
      html: true,
      guardFormulas: false,
      groupRows: false,
    });
    grid.clipboardOptions = { notes: true };
    expect(grid.clipboardOptions.notes).to.equal(true);
    expect((await grid.copy()).text).to.equal(
      'p0\tName 0\t\np1\tName 1\tName: Call back on Monday',
    );
    expect((await grid.copy({ notes: false })).text).to.equal(plain.text);
    const seen = await warnings(async () => {
      expect((await grid.copy({ notes: 'yes' as never })).columnCount).to.equal(3);
    });
    expect(seen.length).to.equal(1);
  });

  it('adds the notes column to a PDF, and takes its words from the message table', async () => {
    const grid = await mounted({
      messages: {
        notesColumn: 'Notizen',
        noteLine: '{column} → {text}',
        noteLineBy: '{author}: {text}',
      },
    });
    grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'name', endColumn: 'city' }];
    const csv = await (await grid.exportCsv({ notes: true, scope: 'range' })).text();
    expect(csv).to.equal(
      `Name,City,Notizen\r\nName 0,${data()[0].city},\r\nName 1,${data()[1].city},"Name → Call back on Monday\nDana: Moved in March"\r\n`,
    );
    grid.messages = {};
    await grid.whenIdle();
    const pdf = await readPdf(await grid.exportPdf({ notes: true, scope: 'range', wrap: true }));
    const lines = pdfLines(pdf.pages[0]);
    expect(lines[0]).to.deep.equal(['Name', 'City', 'Notes']);
    expect(lines[2]).to.deep.equal(['Name 1', data()[1].city, 'Name: Call back on Monday']);
    expect(lines[3]).to.deep.equal(['City: Moved in March (Dana)']);
  });
});
