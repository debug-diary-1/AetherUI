/**
 * Faults of exports, each as its mechanism at a small size: Cancel while a part of the file is
 * being compressed.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridExportEventDetail, AeGridExportStartEventDetail } from '../src/index';
import { mount, press, root } from './helpers';
import { keyPress, mouseClick as mouse } from './input';

type Format = 'csv' | 'xlsx' | 'pdf';
const FORMATS: Format[] = ['csv', 'xlsx', 'pdf'];
const MENU = {
  csv: 'CSV (current view)',
  xlsx: 'Excel (current view)',
  pdf: 'PDF (current view)',
};
const columns = [
  { id: 'id', header: 'Id', type: 'number' as const, width: 90 },
  { id: 'city', header: 'City', width: 160 },
];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function until(check: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = performance.now() + ms;
  while (!check()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
    await wait(20);
  }
}

/** Rows whose city takes `slow.ms` to read: an export that lasts as long as a test needs. */
function slowRows(count: number) {
  const slow = { ms: 0 };
  const data = Array.from({ length: count }, (_, i) => {
    const record = { id: i + 1 } as { id: number; city: string };
    Object.defineProperty(record, 'city', {
      enumerable: true,
      get() {
        if (slow.ms > 0) {
          const end = performance.now() + slow.ms;
          while (performance.now() < end);
        }
        return `City ${i % 7}`;
      },
    });
    return record;
  });
  return { slow, data };
}

/**
 * Hold the browser's `CompressionStream` shut: what is written to one is not compressed until
 * `restore()`. The pages of a PDF and the parts of a workbook are compressed with it, so an
 * export stays where it compresses for as long as a test wants.
 */
function holdCompression() {
  const Real = window.CompressionStream;
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const state = {
    /** Chunks that are waiting to be compressed. */
    held: 0,
    restore(): void {
      release();
      window.CompressionStream = Real;
    },
  };
  window.CompressionStream = class {
    readonly writable: WritableStream;
    readonly readable: ReadableStream;
    constructor(format: CompressionFormat) {
      const held = new TransformStream({
        async transform(chunk, controller) {
          state.held++;
          await gate;
          controller.enqueue(chunk);
        },
      });
      this.writable = held.writable;
      this.readable = held.readable.pipeThrough(new Real(format));
    }
  } as unknown as typeof CompressionStream;
  return state;
}

/** Stand in for the browser's download: record the files a link would have saved. */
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

/** Promises that were rejected and that nobody handled. */
function unhandled(): { seen: string[]; restore(): void } {
  const seen: string[] = [];
  const listener = (event: PromiseRejectionEvent) => {
    seen.push(String((event.reason as Error | undefined)?.name ?? event.reason));
    event.preventDefault();
  };
  window.addEventListener('unhandledrejection', listener);
  return { seen, restore: () => window.removeEventListener('unhandledrejection', listener) };
}

function exportsOf(grid: AeGrid) {
  const log: string[] = [];
  const starts: AeGridExportStartEventDetail[] = [];
  const done: AeGridExportEventDetail[] = [];
  grid.addEventListener('ae-grid-export-start', (event) => {
    log.push('start');
    starts.push((event as CustomEvent<AeGridExportStartEventDetail>).detail);
  });
  grid.addEventListener('ae-grid-export', (event) => {
    log.push('export');
    done.push((event as CustomEvent<AeGridExportEventDetail>).detail);
  });
  return { log, starts, done };
}

const run = (grid: AeGrid, format: Format, options: Record<string, unknown> = {}) =>
  format === 'csv'
    ? grid.exportCsv(options)
    : format === 'xlsx'
      ? grid.exportXlsx(options)
      : grid.exportPdf(options);

const live = () => document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '';
const notice = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="export-progress"]');
const noticeButton = (grid: AeGrid) =>
  root(grid).querySelector<HTMLButtonElement>('[part~="export-cancel"]');

/** Choose an item of the Export submenu, as a person does from a cell. */
async function fromMenu(grid: AeGrid, format: Format): Promise<void> {
  const target = grid.getCellElement(1, 'city') as HTMLElement;
  const box = target.getBoundingClientRect();
  target.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: 2,
      clientX: box.left + 6,
      clientY: box.top + 6,
    }),
  );
  await grid.whenIdle();
  const item = (label: string) =>
    [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.querySelector('.menu-label')?.textContent === label,
    ) as HTMLElement;
  item('Export').focus();
  // The submenu opens towards the inline end.
  press(grid, grid.getAttribute('dir') === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
  item(MENU[format]).click();
}

describe('<ae-grid> export: Cancel while a part of the file is compressed', () => {
  /** An export from the menu that cannot finish, with its notice on display. */
  async function held(format: Format) {
    // A PDF and a workbook stay at their compression; CSV has none, so its rows are slow.
    const rows = slowRows(format === 'csv' ? 8000 : 300);
    const grid = await mount({ columns, data: rows.data, rowId: 'id', locale: 'en-US' });
    const seen = exportsOf(grid);
    const files = downloads();
    const lost = unhandled();
    const hold = holdCompression();
    if (format === 'csv') rows.slow.ms = 0.25;
    await fromMenu(grid, format);
    await until(() => notice(grid) !== null, 'the notice');
    if (format !== 'csv') expect(hold.held).to.be.greaterThan(0);
    return {
      grid,
      seen,
      files,
      lost,
      hold,
      restore(): void {
        rows.slow.ms = 0;
        hold.restore();
        files.restore();
        lost.restore();
      },
    };
  }

  for (const format of FORMATS) {
    it(`takes the notice of a ${format} export away at once, saves nothing and leaves focus where it was`, async () => {
      const stand = await held(format);
      const { grid } = stand;
      try {
        const focus = root(grid).activeElement;
        expect(focus?.getAttribute('role')).to.equal('gridcell');
        const button = noticeButton(grid) as HTMLButtonElement;
        const at = button.getBoundingClientRect();
        await mouse(at.left + at.width / 2, at.top + at.height / 2);
        await frame();
        await frame();
        // Nothing was released: the part that was being compressed is still held.
        expect(notice(grid) === null, 'the notice is gone').to.equal(true);
        expect(live()).to.equal('Export cancelled');
        expect(root(grid).activeElement === focus, 'focus is where it was').to.equal(true);
        stand.restore();
        await wait(250);
        expect(stand.seen.log).to.deep.equal(['start']);
        expect(stand.files.saved).to.deep.equal([]);
        expect(stand.lost.seen).to.deep.equal([]);
        expect(notice(grid) === null).to.equal(true);
        expect(live()).to.equal('Export cancelled');
      } finally {
        stand.restore();
      }
    });

    it(`rejects a ${format} export from code as soon as its signal aborts`, async () => {
      const rows = slowRows(format === 'csv' ? 8000 : 300);
      const grid = await mount({ columns, data: rows.data, rowId: 'id', locale: 'en-US' });
      const seen = exportsOf(grid);
      const files = downloads();
      const lost = unhandled();
      const hold = holdCompression();
      const stop = new AbortController();
      try {
        let progressed = 0;
        grid.addEventListener('ae-grid-export-progress', () => progressed++);
        if (format === 'csv') rows.slow.ms = 0.25;
        const outcome = run(grid, format, { signal: stop.signal, downloadFileName: 'rows' }).then(
          () => 'a file',
          (error: Error) => error.name,
        );
        await until(
          () => (format === 'csv' ? progressed > 0 : hold.held > 0),
          'the export to last',
        );
        stop.abort();
        const settled = await Promise.race([outcome, wait(100).then(() => 'still running')]);
        expect(settled).to.equal('AbortError');
        rows.slow.ms = 0;
        hold.restore();
        await wait(250);
        expect(seen.log).to.deep.equal(['start']);
        expect(files.saved).to.deep.equal([]);
        expect(lost.seen).to.deep.equal([]);
      } finally {
        rows.slow.ms = 0;
        hold.restore();
        files.restore();
        lost.restore();
      }
    });
  }

  it('does the same for Escape in a cell, and the next export starts clean', async () => {
    const stand = await held('pdf');
    const { grid } = stand;
    try {
      const focus = root(grid).activeElement;
      await keyPress('Escape');
      await frame();
      await frame();
      expect(notice(grid) === null, 'the notice is gone').to.equal(true);
      expect(live()).to.equal('Export cancelled');
      expect(root(grid).activeElement === focus).to.equal(true);
      stand.hold.restore();
      await wait(250);
      expect(stand.seen.log).to.deep.equal(['start']);
      // The cancelled export left nothing behind: the next one writes its file.
      await fromMenu(grid, 'pdf');
      await until(() => stand.seen.done.length === 1, 'the second export');
      expect(stand.seen.log).to.deep.equal(['start', 'start', 'export']);
      expect(stand.files.saved).to.deep.equal(['export.pdf']);
      expect(live()).to.equal('Exported 300 rows to PDF');
      expect(stand.lost.seen).to.deep.equal([]);
    } finally {
      stand.restore();
    }
  });

  it('keeps focus in the cell when Cancel is reached with the keyboard as well', async () => {
    const stand = await held('xlsx');
    const { grid } = stand;
    try {
      const focus = root(grid).activeElement as HTMLElement;
      const button = noticeButton(grid) as HTMLButtonElement;
      button.focus();
      expect(root(grid).activeElement === button).to.equal(true);
      await keyPress('Enter');
      await frame();
      expect(notice(grid) === null, 'the notice is gone').to.equal(true);
      // The button is gone: focus goes back to the cell it came from, not to the page.
      expect(root(grid).activeElement === focus, 'focus is back in the cell').to.equal(true);
      expect(document.activeElement === grid).to.equal(true);
    } finally {
      stand.restore();
    }
  });
});
