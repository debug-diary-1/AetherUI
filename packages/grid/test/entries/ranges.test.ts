import { expect } from '@open-wc/testing';
import '../../src/features/ranges';
import { pdfWriter, xlsxWriter } from '../../src/internal/export-writers';
import { columns, part, rowCount, smoke } from './smoke';

void [columns, part, rowCount];

smoke('ranges', [], async (grid) => {
  grid.ranges = [{ startRow: 0, endRow: 2, startColumn: 'id', endColumn: 'name' }];
  await grid.whenIdle();
  expect(grid.ranges).to.have.length(1);
  const csv = await grid.exportCsv();
  expect(await csv.text()).to.contain('Name 0');
  // The writers of Excel and PDF files are not on the page until a file is asked for, and
  // exports that start together share the one load of their writer.
  expect(xlsxWriter.ready(), 'Excel writer before the first export').to.equal(undefined);
  expect(pdfWriter.ready(), 'PDF writer before the first export').to.equal(undefined);
  const started: string[] = [];
  grid.addEventListener('ae-grid-export-start', (event) =>
    started.push((event as CustomEvent<{ format: string }>).detail.format),
  );
  const head = async (blob: Blob, length: number) =>
    String.fromCharCode(...new Uint8Array(await blob.slice(0, length).arrayBuffer()));
  const [xlsx, again, pdf] = await Promise.all([
    grid.exportXlsx(),
    grid.exportXlsx(),
    grid.exportPdf(),
  ]);
  expect(xlsx.size).to.be.greaterThan(1000);
  expect(again.size).to.equal(xlsx.size);
  expect(await head(xlsx, 2)).to.equal('PK');
  expect(await head(pdf, 5)).to.equal('%PDF-');
  expect(started.sort()).to.deep.equal(['pdf', 'xlsx', 'xlsx']);
  expect(xlsxWriter.ready(), 'Excel writer after the first export').to.not.equal(undefined);
  expect(pdfWriter.ready(), 'PDF writer after the first export').to.not.equal(undefined);
});
