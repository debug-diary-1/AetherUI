/**
 * Faults of exports, each as its mechanism at a small size: Cancel while a part of the file is
 * being compressed, the notice of an export from the menu against the edges of the grid, number
 * options outside their range, and what an export tells the console.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridExportEventDetail, AeGridExportStartEventDetail } from '../src/index';
import { SCHEMES, contrast, resetScheme, scan, useScheme } from './accessibility';
import { readPdf } from './files';
import { boxes, makeFont } from './fonts';
import { mount, press, root } from './helpers';
import { keyPress, mouseClick as mouse, viewport } from './input';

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
const plain = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: i + 1, city: `City ${i % 7}` }));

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
const noticeText = (grid: AeGrid) =>
  root(grid).querySelector('[part~="export-progress-text"]')?.textContent ?? '';
const noticeButton = (grid: AeGrid) =>
  root(grid).querySelector<HTMLButtonElement>('[part~="export-cancel"]');

/** Choose an item of the Export submenu, as a person does from a cell. */
async function fromMenu(grid: AeGrid, format: Format, column = 'city'): Promise<void> {
  const target = grid.getCellElement(1, column) as HTMLElement;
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

/** Collect console warnings while `task` runs. */
async function warnings(task: () => Promise<unknown>): Promise<string[]> {
  const seen: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '));
  };
  try {
    await task();
  } finally {
    console.warn = original;
  }
  return seen;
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

describe('<ae-grid> export: the notice stays inside the grid', () => {
  const LONG = {
    exportStarting:
      'Der Export nach {format} wird gerade vorbereitet, bitte einen Augenblick Geduld',
    exportProgress:
      'Der Export nach {format} läuft: bisher wurden {done} von insgesamt {total} Zeilen geschrieben',
    exportCancel: 'Exportvorgangabbrechen',
  };

  interface Edges {
    left: number;
    right: number;
    top: number;
    bottom: number;
    scroll: number;
    /** Past an edge of the window. */
    window: number;
    frames: number;
  }

  /**
   * An export from the menu whose count grows by two characters while the notice shows; the
   * notice is measured against the grid in every frame. What it reaches past each edge, at most.
   */
  async function measured(
    width: number,
    dir: 'ltr' | 'rtl',
    messages?: Record<string, string>,
    format: Format = 'csv',
  ): Promise<Edges> {
    // 160 rows between two looks at the clock, an eighth of a second: the notice comes up at
    // some hundred rows and is still there when a thousand are written.
    const rows = slowRows(4000);
    const grid = await mount(
      { columns, data: rows.data, rowId: 'id', locale: 'en-US', ...(messages ? { messages } : {}) },
      { width, height: 300 },
    );
    if (dir === 'rtl') {
      grid.setAttribute('dir', 'rtl');
      await grid.whenIdle();
    }
    const files = downloads();
    const worst: Edges = { left: 0, right: 0, top: 0, bottom: 0, scroll: 0, window: 0, frames: 0 };
    const texts = new Set<number>();
    // A PDF waits at its first page until the notice is up: it comes up with its first words,
    // before any count.
    const hold = format === 'pdf' ? holdCompression() : null;
    try {
      rows.slow.ms = 0.8;
      await fromMenu(grid, format);
      await until(() => notice(grid) !== null, 'the notice');
      if (hold) {
        expect(noticeText(grid)).to.match(/…$|bitte/);
        texts.add(noticeText(grid).length);
        hold.restore();
      }
      for (;;) {
        const el = notice(grid);
        if (!el) break;
        const box = el.getBoundingClientRect();
        const within = grid.getBoundingClientRect();
        worst.left = Math.max(worst.left, within.left - box.left);
        worst.right = Math.max(worst.right, box.right - within.right);
        worst.top = Math.max(worst.top, within.top - box.top);
        worst.bottom = Math.max(worst.bottom, box.bottom - within.bottom);
        worst.scroll = Math.max(worst.scroll, el.scrollWidth - el.clientWidth);
        const page = document.documentElement;
        worst.window = Math.max(
          worst.window,
          -box.left,
          box.right - page.clientWidth,
          box.bottom - page.clientHeight,
        );
        worst.frames++;
        texts.add(noticeText(grid).length);
        // The count has grown from three characters to five: the rest may go fast.
        if (/1,\d{3} /.test(noticeText(grid)) && worst.frames > 4) rows.slow.ms = 0;
        await frame();
      }
      expect(texts.size, 'the text grew while the notice showed').to.be.greaterThan(1);
      return worst;
    } finally {
      rows.slow.ms = 0;
      hold?.restore();
      files.restore();
    }
  }

  const round = (edges: Edges) =>
    `left ${Math.max(0, Math.round(edges.left))}, right ${Math.max(0, Math.round(edges.right))}, top ${Math.max(0, Math.round(edges.top))}, bottom ${Math.max(0, Math.round(edges.bottom))}, scroll ${edges.scroll}, window ${Math.max(0, Math.round(edges.window))}`;
  const INSIDE = 'left 0, right 0, top 0, bottom 0, scroll 0, window 0';

  before(() => viewport(1400, 700));
  after(() => viewport());

  for (const width of [280, 320, 390, 768, 1280]) {
    for (const dir of ['ltr', 'rtl'] as const) {
      it(`at ${width} px, ${dir}, while the count grows`, async () => {
        expect(round(await measured(width, dir))).to.equal(INSIDE);
      });
    }
  }

  for (const width of [280, 390, 1280]) {
    for (const dir of ['ltr', 'rtl'] as const) {
      it(`at ${width} px, ${dir}, with long translated texts`, async () => {
        expect(round(await measured(width, dir, LONG))).to.equal(INSIDE);
      });
    }
  }

  for (const width of [280, 390]) {
    for (const dir of ['ltr', 'rtl'] as const) {
      it(`at ${width} px, ${dir}, from its first words to a count`, async () => {
        expect(round(await measured(width, dir, undefined, 'pdf'))).to.equal(INSIDE);
      });
    }
  }

  describe('in a window as wide as a phone', () => {
    before(() => viewport(390, 700));
    after(() => viewport(1400, 700));

    // A grid that fills the window, and one that is wider than the window is: the notice is
    // in the part of the grid that can be seen.
    for (const width of [374, 640]) {
      for (const dir of ['ltr', 'rtl'] as const) {
        it(`at ${width} px, ${dir}, while the count grows`, async () => {
          expect(document.documentElement.clientWidth).to.equal(390);
          expect(round(await measured(width, dir))).to.equal(INSIDE);
        });

        it(`at ${width} px, ${dir}, with long translated texts`, async () => {
          expect(round(await measured(width, dir, LONG))).to.equal(INSIDE);
        });

        it(`at ${width} px, ${dir}, from its first words to a count`, async () => {
          expect(round(await measured(width, dir, undefined, 'pdf'))).to.equal(INSIDE);
        });
      }
    }
  });

  it('stays in the part of a grid that is in the window, and passes the scan in every scheme', async () => {
    // A grid taller than the window: its last rows are below the fold. Its export lasts
    // longer than the scans do (it is cancelled at the end).
    const rows = slowRows(90_000);
    const grid = await mount(
      { columns, data: rows.data, rowId: 'id', locale: 'en-US' },
      { width: 390, height: 1200 },
    );
    const files = downloads();
    try {
      rows.slow.ms = 0.8;
      await fromMenu(grid, 'csv');
      await until(() => notice(grid) !== null, 'the notice');
      const box = (notice(grid) as HTMLElement).getBoundingClientRect();
      const within = grid.getBoundingClientRect();
      expect(box.bottom <= document.documentElement.clientHeight, 'in the window').to.equal(true);
      expect(
        box.top >= within.top && box.left >= within.left && box.right <= within.right,
      ).to.equal(true);
      const parts = ['export-progress-text', 'export-cancel'].map(
        (part) => root(grid).querySelector(`[part~="${part}"]`) as HTMLElement,
      );
      for (const scheme of SCHEMES) {
        // With the system's colors only, and themed as an application themes it.
        for (const themed of [false, true]) {
          await useScheme(grid, scheme, themed);
          const where = `${scheme}${themed ? ', themed' : ''}`;
          expect(await scan(grid), where).to.deep.equal([]);
          if (scheme !== 'forced') {
            for (const part of parts) {
              expect(contrast(part), `${part.getAttribute('part')}, ${where}`).to.be.at.least(4.5);
            }
          }
          // It was the notice that was scanned: the export still runs.
          expect(parts.every((part) => part.isConnected) && notice(grid) !== null, where).to.equal(
            true,
          );
        }
      }
      await keyPress('Escape');
      await until(() => notice(grid) === null, 'the notice to close');
    } finally {
      rows.slow.ms = 0;
      files.restore();
      await resetScheme(grid);
    }
  });
});

describe('<ae-grid> export: number options outside their range', () => {
  // A small sheet of paper: a few rows a page.
  const paper = { pageSize: { width: 144, height: 144 } };

  async function exported(grid: AeGrid, options: Record<string, unknown>) {
    let detail: AeGridExportEventDetail | undefined;
    const listener = (event: Event) => {
      detail = (event as CustomEvent<AeGridExportEventDetail>).detail;
    };
    grid.addEventListener('ae-grid-export', listener);
    let blob: Blob | undefined;
    const seen = await warnings(async () => {
      blob = await grid.exportPdf(options);
    });
    grid.removeEventListener('ae-grid-export', listener);
    return { blob: blob as Blob, detail: detail as AeGridExportEventDetail, seen };
  }

  it('uses the nearest allowed number of pages and says which', async () => {
    const grid = await mount({ columns: [columns[0]], data: plain(60), rowId: 'id' });
    const whole = await exported(grid, { ...paper, maxPages: 41 });
    expect(whole.seen).to.deep.equal([]);
    const pages = whole.detail.pageCount as number;
    expect(pages).to.be.within(5, 40);
    expect(whole.detail.truncated).to.equal(false);

    const cases: Array<[unknown, number, string]> = [
      [0, 1, 'exportPdf options.maxPages must be between 1 and 50000, got 0; using 1'],
      [-3, 1, 'exportPdf options.maxPages must be between 1 and 50000, got -3; using 1'],
      [0.4, 1, 'exportPdf options.maxPages must be between 1 and 50000, got 0.4; using 1'],
      [2.7, 2, 'exportPdf options.maxPages must be a whole number, got 2.7; using 2'],
      [
        7e9,
        pages,
        'exportPdf options.maxPages must be between 1 and 50000, got 7000000000; using 50000',
      ],
      [
        Infinity,
        pages,
        'exportPdf options.maxPages must be between 1 and 50000, got Infinity; using 50000',
      ],
      [
        -Infinity,
        1,
        'exportPdf options.maxPages must be between 1 and 50000, got -Infinity; using 1',
      ],
      [NaN, pages, 'exportPdf options.maxPages must be a number, got NaN; using 2000'],
      ['3', pages, 'exportPdf options.maxPages must be a number, got "3"; using 2000'],
      [null, pages, 'exportPdf options.maxPages must be a number, got null; using 2000'],
      [[4], pages, 'exportPdf options.maxPages must be a number, got [4]; using 2000'],
    ];
    for (const [given, held, said] of cases) {
      const result = await exported(grid, { ...paper, maxPages: given });
      expect(result.detail.pageCount, String(given)).to.equal(held);
      expect(result.detail.truncated, String(given)).to.equal(held < pages);
      expect(
        result.seen.filter((text) => text.includes('maxPages')),
        String(given),
      ).to.deep.equal([`[ae-grid] ${said}`]);
    }
    // Inside the range nothing is said, at either end of it.
    for (const given of [1, 2, 50_000]) {
      const result = await exported(grid, { ...paper, maxPages: given });
      expect(result.seen.filter((text) => text.includes('options.maxPages'))).to.deep.equal([]);
    }
  });

  it('does the same for the paper, the margin, the size of the text and the lines of a cell', async () => {
    const grid = await mount({ columns, data: plain(12), rowId: 'id' });
    const at = async (options: Record<string, unknown>) => {
      const result = await exported(grid, { compress: false, tagged: false, ...options });
      const pdf = await readPdf(result.blob);
      return {
        seen: result.seen,
        page: [pdf.pages[0].width, pdf.pages[0].height],
        size: pdf.pages[0].texts.find((text) => text.text === 'City 3')?.size,
        left: Math.min(...pdf.pages[0].texts.map((text) => text.x)),
      };
    };
    const usual = await at({});
    expect(usual.seen).to.deep.equal([]);
    expect([usual.page.join(), usual.size]).to.deep.equal(['595.28,841.89', 9]);

    const small = await at({ pageSize: { width: 10, height: 1e6 }, fit: 'split' });
    expect(small.page).to.deep.equal([144, 14400]);
    expect(small.seen).to.deep.equal([
      '[ae-grid] exportPdf options.pageSize.width must be between 144 and 14400, got 10; using 144',
      '[ae-grid] exportPdf options.pageSize.height must be between 144 and 14400, got 1000000; using 14400',
    ]);

    const text = await at({ fontSize: 100 });
    expect(text.size).to.equal(24);
    expect(text.seen).to.deep.equal([
      '[ae-grid] exportPdf options.fontSize must be between 4 and 24, got 100; using 24',
    ]);
    expect((await at({ fontSize: 1.5 })).seen).to.deep.equal([
      '[ae-grid] exportPdf options.fontSize must be between 4 and 24, got 1.5; using 4',
    ]);
    // A size between whole numbers is a size.
    expect((await at({ fontSize: 9.5 })).seen).to.deep.equal([]);

    const wide = await at({ margin: 5000 });
    expect(wide.seen).to.deep.equal([
      '[ae-grid] exportPdf options.margin must be between 0 and 148.82, got 5000; using 148.82',
    ]);
    expect(wide.left).to.be.greaterThan(148);
    expect((await at({ margin: -1 })).seen).to.deep.equal([
      '[ae-grid] exportPdf options.margin must be between 0 and 148.82, got -1; using 0',
    ]);
    expect((await at({ margin: 0 })).seen).to.deep.equal([]);

    expect((await at({ wrap: true, maxLines: 0 })).seen).to.deep.equal([
      '[ae-grid] exportPdf options.maxLines must be between 1 and 20, got 0; using 1',
    ]);
    expect((await at({ wrap: true, maxLines: 3.5 })).seen).to.deep.equal([
      '[ae-grid] exportPdf options.maxLines must be a whole number, got 3.5; using 3',
    ]);
    expect((await at({ wrap: true, maxLines: 99 })).seen).to.deep.equal([
      '[ae-grid] exportPdf options.maxLines must be between 1 and 20, got 99; using 20',
    ]);
  });

  it('says when a signal is not one, and when a title is cut', async () => {
    const grid = await mount({ columns, data: plain(3), rowId: 'id' });
    for (const format of FORMATS) {
      const seen = await warnings(() => run(grid, format, { signal: 'stop' }));
      const name = `export${format[0].toUpperCase()}${format.slice(1)} options`;
      expect(seen, format).to.deep.equal([
        `[ae-grid] ${name}.signal must be an AbortSignal, got "stop"; the export cannot be stopped`,
      ]);
    }
    const titled = await exported(grid, { title: 'x'.repeat(201) });
    expect(titled.seen).to.deep.equal([
      '[ae-grid] exportPdf options.title is longer than 200 characters; the first 200 are used',
    ]);
    expect((await exported(grid, { title: 'y'.repeat(200) })).seen).to.deep.equal([]);
    const many = await warnings(() =>
      grid.exportCsv({ columns: Array.from({ length: 2001 }, () => 'city') }),
    );
    expect(many).to.deep.equal([
      '[ae-grid] exportCsv options.columns holds 2001 ids; the first 2000 are used',
    ]);
    // No signal, said either way, is no signal.
    expect(await warnings(() => grid.exportCsv({ signal: undefined }))).to.deep.equal([]);
    expect(
      await warnings(() => grid.exportCsv({ signal: null as unknown as AbortSignal })),
    ).to.deep.equal([]);
  });

  it('refuses something that only looks like a signal, and still writes the file', async () => {
    const grid = await mount({ columns, data: plain(3), rowId: 'id' });
    let blob: Blob | undefined;
    const seen = await warnings(async () => {
      blob = await grid.exportPdf({ signal: { aborted: true } as unknown as AbortSignal });
    });
    expect(seen).to.deep.equal([
      '[ae-grid] exportPdf options.signal must be an AbortSignal, got {"aborted":true}; the export cannot be stopped',
    ]);
    expect((await readPdf(blob as Blob)).pages.length).to.equal(1);
  });
});

describe('<ae-grid> export: what the console is told', () => {
  const paper = { pageSize: { width: 144, height: 144 }, tagged: false };

  it('says that a default cut a PDF short, and nothing when the caller set the limit', async () => {
    const grid = await mount({ columns: [columns[0]], data: plain(9000), rowId: 'id' });
    const seen = exportsOf(grid);
    // The limit is the caller's: the file says that it is cut, the console does not.
    const chosen = await warnings(() => grid.exportPdf({ ...paper, maxPages: 3 }));
    expect(seen.done[0]).to.include({ pageCount: 3, truncated: true });
    expect(chosen).to.deep.equal([]);
    // The default, said out loud, is the caller's limit too.
    const said = await warnings(() => grid.exportPdf({ ...paper, maxPages: 2000 }));
    expect(seen.done[1]).to.include({ pageCount: 2000, truncated: true });
    expect(said).to.deep.equal([]);
    // Nobody chose: the console names the limit and the option.
    const silent = await warnings(() => grid.exportPdf(paper));
    expect(seen.done[2]).to.include({ pageCount: 2000, truncated: true });
    expect(silent).to.deep.equal([
      `[ae-grid] export to PDF stopped after ${seen.done[2].rowCount} rows: the file holds 2000 pages unless maxPages says otherwise`,
    ]);
    // A limit that was not understood is not a choice. (Other paper: a message is said once.)
    const other = { ...paper, pageSize: { width: 150, height: 160 } };
    const wrong = await warnings(() => grid.exportPdf({ ...other, maxPages: 'many' }));
    expect(seen.done[3]).to.include({ pageCount: 2000, truncated: true });
    expect(seen.done[3].rowCount).not.to.equal(seen.done[2].rowCount);
    expect(wrong).to.deep.equal([
      '[ae-grid] exportPdf options.maxPages must be a number, got "many"; using 2000',
      `[ae-grid] export to PDF stopped after ${seen.done[3].rowCount} rows: the file holds 2000 pages unless maxPages says otherwise`,
    ]);
    // A limit that was moved into its range is one: the warning about the number is all.
    const moved = await warnings(() => grid.exportPdf({ ...paper, maxPages: -8 }));
    expect(seen.done[4]).to.include({ pageCount: 1, truncated: true });
    expect(moved).to.deep.equal([
      '[ae-grid] exportPdf options.maxPages must be between 1 and 50000, got -8; using 1',
    ]);
  });

  it('says nothing about a PDF from the menu that its page limit cut, and shows it', async () => {
    // Some 2,300 pages of the default paper: more than a file from the menu holds.
    const count = 100_000;
    const grid = await mount({
      columns: [columns[0]],
      data: { rowCount: count, columns: { id: Float64Array.from({ length: count }, (_, i) => i) } },
      locale: 'en-US',
    });
    const seen = exportsOf(grid);
    const files = downloads();
    try {
      const said = await warnings(async () => {
        await fromMenu(grid, 'pdf', 'id');
        await until(() => seen.done.length === 1, 'the export', 20_000);
      });
      expect(seen.done[0]).to.include({ pageCount: 2000, truncated: true });
      expect(said).to.deep.equal([]);
      // The person at the grid is told, where it is seen and where it is heard.
      const text = `Exported the first ${seen.done[0].rowCount.toLocaleString('en-US')} rows to PDF; the rest did not fit`;
      expect(noticeText(grid)).to.equal(text);
      expect(live()).to.equal(text);
      await keyPress('Escape');
      await until(() => notice(grid) === null, 'the notice to close');
      // The same rows from code, without a limit in the call: the console names the option.
      const coded = await warnings(() => grid.exportPdf());
      expect(seen.done[1]).to.include({ pageCount: 2000, truncated: true });
      expect(coded).to.deep.equal([
        `[ae-grid] export to PDF stopped after ${seen.done[1].rowCount} rows: the file holds 2000 pages unless maxPages says otherwise`,
      ]);
    } finally {
      files.restore();
    }
  });

  it('says that characters were replaced only when no font was given, and never counts shaping', async () => {
    const grid = await mount({
      columns: [
        { id: 'id', header: 'Id', width: 90 },
        { id: 'city', header: 'City', width: 200 },
      ],
      data: [
        { id: 1, city: 'Київ' },
        { id: 2, city: 'שלום' },
      ],
      rowId: 'id',
      locale: 'en-US',
    });
    const seen = exportsOf(grid);
    // The standard fonts lost eight characters, and nothing in the call says that it knows.
    const standard = await warnings(() => grid.exportPdf());
    expect(seen.done[0].replacedCharacters).to.equal(8);
    expect(standard).to.deep.equal([
      '[ae-grid] export to PDF: 8 characters are not in the standard fonts of the file and were written as "?"; give exportPdf() a font that has them',
    ]);
    // A font was given: what it lacks and what cannot be shaped are in the event, announced,
    // and not in the console.
    const font = makeFont({ glyphs: boxes(' ?.…-0123456789IdCityPage ofשלום') });
    const own = await warnings(() => grid.exportPdf({ font }));
    expect(seen.done[1]).to.include({ replacedCharacters: 4, unshapedCharacters: 4 });
    expect(own).to.deep.equal([]);
    expect(live()).to.equal(
      'Exported to PDF; 4 characters are not in its fonts and were written as ?\nExported to PDF; 4 characters of scripts that need shaping are not drawn as they are written',
    );
  });
});
