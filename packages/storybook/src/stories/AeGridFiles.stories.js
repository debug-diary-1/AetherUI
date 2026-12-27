import { html } from 'lit';
import { expect, userEvent, waitFor } from 'storybook/test';
import '@aetherui-kit/grid/define';
import { createOrders } from './grid-data.js';
import {
  button,
  focusedElement,
  gridIn,
  gridOf,
  holdCompression,
  makeBoxFont,
  menuItem,
  nextEvent,
  part,
  replaceDownloads,
  setStatus,
  statusOf,
  statusStyle,
  storyOf,
  storyStyle,
  toolbarStyle,
} from './grid-story-helpers.js';
import {
  createReadings,
  pageColumns,
  readingColumns,
  scriptColumns,
  scriptRows,
  scriptText,
} from './grid-more-data.js';

const README = 'https://github.com/debug-diary-1/AetherUI/blob/main/packages/grid/README.md';

export default {
  title: 'Components/Grid Files',
  component: 'ae-grid',
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        component: `
More about the files \`<ae-grid>\` (package \`@aetherui-kit/grid\`) writes. CSV, XLSX and the basic PDF export are under **Components / Grid** and **Components / Grid More**.

- **PDF with a font of the page:** \`exportPdf({ font })\` writes the text in a TrueType font the page hands over, for text beyond Windows-1252. The export has no shaping engine, and it says how many characters that concerns.
- **Tagged PDF:** the file says what its content is (a table with header cells), for screen readers and tools that extract text.
- **The notice of an export from the menu:** progress and a Cancel button for an export that takes a while.
- **Limits and a refusal:** a PDF holds at most 2,000 pages unless \`maxPages\` says otherwise, and the cancelable \`ae-grid-export-start\` tells a page what an export is about to do.

The [package README](${README}#export) is the full reference.
`,
      },
    },
  },
};

const gridHeight = '--ae-grid-height: 320px;';
/** The first bytes of a file as text: a PDF says its version there. */
const headOf = async (blob) => (await blob.slice(0, 8).text()).trim();
const latin = async (blob) => new TextDecoder('latin1').decode(await blob.arrayBuffer());
const announced = () => document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '';

// ── A font of the page ───────────────────────────────────────────────────────

// Made in the page, never fetched: every glyph of this font is a box. One font holds every
// character the table writes, the other lacks the check mark.
const wholeFont = () => makeBoxFont(scriptText);
const fontWithoutMark = () => makeBoxFont(scriptText.replaceAll('✓', ''));
const sayPdf = (event) => {
  const { pageCount, replacedCharacters, unshapedCharacters, tagged, size } = event.detail;
  setStatus(
    event.currentTarget,
    `PDF, pages: ${pageCount}, bytes: ${size}. Written as ?: ${replacedCharacters}. Of scripts that need shaping: ${unshapedCharacters}. Tagged: ${tagged}`,
  );
};
const savePdf = (options) => (event) =>
  gridOf(event).exportPdf({ downloadFileName: 'customers', ...options() });

export const PdfFont = {
  name: 'PDF with a font of the page',
  parameters: {
    docs: {
      description: {
        story:
          'Without `font` a PDF uses the two fonts every reader has, which hold the Windows-1252 characters; every other character is written as `?` and counted in `replacedCharacters`. For other scripts the page hands over the bytes of a TrueType font it has loaded itself (`font`, optionally `boldFont`): the text is written in it and the glyphs in use are embedded, so it can be searched and copied. The package ships no font and the export makes no request. **This story builds a small font in the page whose every glyph is a box**, so the file it saves shows boxes; a real page loads a real font. Scripts written left to right with one glyph per character come out right (Latin, Greek, Cyrillic, Armenian, Georgian, Chinese, Japanese, Korean). The export has **no shaping engine and no bidirectional algorithm**: the letters of Arabic, Hebrew, the Indic scripts, Thai and others are written one glyph each, and `unshapedCharacters` counts them (the Hebrew and Arabic names here). A character the font lacks is written as `?`. A file that is not a font the export can embed is ignored with a console warning. `font` is an option of the call in the code of the page: bytes, not data, so no document or saved view can set it.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button size="sm" variant="secondary" @click=${savePdf(() => ({}))}>
          Standard fonts
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${savePdf(() => ({ font: wholeFont() }))}>
          With a font of the page
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${savePdf(() => ({ font: fontWithoutMark() }))}
        >
          With a font that lacks ✓
        </ae-button>
      </div>
      <ae-grid
        aria-label="Customers in five scripts"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${scriptColumns}
        .data=${scriptRows}
        @ae-grid-export=${sayPdf}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Nothing exported yet</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const saved = [];
    const restore = replaceDownloads(saved);
    const exports = async (name) => {
      const done = nextEvent(grid, 'ae-grid-export');
      await userEvent.click(button(canvasElement, name));
      const detail = await done;
      await waitFor(() => expect(saved.at(-1)?.name).toBe('customers.pdf'));
      return { detail, file: await latin(saved.at(-1).blob) };
    };
    try {
      // The standard fonts hold Windows-1252: Greek, Cyrillic, Hebrew, Arabic, ł, Ł, ź and ✓
      // are 71 characters, each written as "?". Nothing is embedded.
      const plain = await exports('Standard fonts');
      await expect(plain.detail).toMatchObject({
        format: 'pdf',
        rowCount: 6,
        replacedCharacters: 71,
        unshapedCharacters: 0,
      });
      await expect(plain.file).not.toContain('FontFile2');
      await expect(announced()).toBe(
        'Exported to PDF; 71 characters are not in its fonts and were written as ?',
      );

      // With a font that has every character nothing is replaced. The 12 Hebrew and 15 Arabic
      // letters are written one glyph each, and the export counts them.
      const whole = await exports('With a font of the page');
      await expect(whole.detail).toMatchObject({ replacedCharacters: 0, unshapedCharacters: 27 });
      await expect(whole.file).toContain('FontFile2');
      await expect(whole.file.startsWith('%PDF-')).toBe(true);
      await expect(announced()).toBe(
        'Exported to PDF; 27 characters of scripts that need shaping are not drawn as they are written',
      );
      await expect(statusOf(canvasElement)).toHaveTextContent(
        'Written as ?: 0. Of scripts that need shaping: 27. Tagged: true',
      );

      // A character the font lacks is written as "?" and counted.
      const lacking = await exports('With a font that lacks ✓');
      await expect(lacking.detail).toMatchObject({ replacedCharacters: 1, unshapedCharacters: 27 });
      await expect(saved).toHaveLength(3);
    } finally {
      restore();
    }
    grid.focusCell(0, 'name');
  },
};

// ── Tagged PDF ───────────────────────────────────────────────────────────────

const sayTagged = (event) => {
  const { pageCount, tagged, size } = event.detail;
  setStatus(event.currentTarget, `PDF of ${pageCount} pages, ${size} bytes, tagged: ${tagged}`);
};

export const TaggedPdf = {
  name: 'Tagged PDF',
  parameters: {
    docs: {
      description: {
        story:
          "A tagged PDF says what its content is, so that a screen reader announces a table with its headers and tools that extract text get rows and cells: a `Document` with a `Table`, header cells (`TH`) and data cells (`TD`), the repeated header rows and the page numbers marked as artifacts, the language (`/Lang`, from the grid's `locale`) and the title (the `title` option, else the grid's `aria-label`). The structure has a cost in bytes, so `tagged` follows the size of the export: not set, a file of at most 200,000 cells is tagged and a larger one is not; `true` is honoured up to 1,000,000 cells; `false` never tags. `ae-grid-export` says which it was in `detail.tagged`. A tagged file is PDF 1.5, an untagged one PDF 1.4. The file is not checked against PDF/UA.",
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) => gridOf(event).exportPdf({ downloadFileName: 'orders' })}
        >
          Save as PDF
        </ae-button>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${(event) =>
            gridOf(event).exportPdf({ tagged: false, downloadFileName: 'orders-untagged' })}
        >
          Save without tags
        </ae-button>
      </div>
      <ae-grid
        aria-label="Orders to print"
        style=${gridHeight}
        locale="en-US"
        row-id="id"
        .columns=${pageColumns}
        .data=${createOrders(120, 57)}
        @ae-grid-export=${sayTagged}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>Nothing exported yet</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const saved = [];
    const restore = replaceDownloads(saved);
    try {
      // 120 rows of 6 columns are far below 200,000 cells: the file is tagged without asking.
      let done = nextEvent(grid, 'ae-grid-export');
      await userEvent.click(button(canvasElement, 'Save as PDF'));
      await expect(await done).toMatchObject({ format: 'pdf', rowCount: 120, tagged: true });
      await waitFor(() => expect(saved).toHaveLength(1));
      await expect(saved[0].name).toBe('orders.pdf');
      await expect(await headOf(saved[0].blob)).toBe('%PDF-1.5');
      const tagged = await latin(saved[0].blob);
      await expect(tagged).toContain('/StructTreeRoot');
      // The language is the grid's locale, the title its accessible name.
      await expect(tagged).toContain('/Lang (en-US)');
      await expect(tagged).toContain('/Title (Orders to print)');

      done = nextEvent(grid, 'ae-grid-export');
      await userEvent.click(button(canvasElement, 'Save without tags'));
      await expect(await done).toMatchObject({ rowCount: 120, tagged: false });
      await waitFor(() => expect(saved).toHaveLength(2));
      await expect(await headOf(saved[1].blob)).toBe('%PDF-1.4');
      const plain = await latin(saved[1].blob);
      await expect(plain).not.toContain('/StructTreeRoot');
      await expect(plain).toContain('/Lang (en-US)');
      // The structure is what makes the tagged file larger.
      await expect(saved[0].blob.size).toBeGreaterThan(saved[1].blob.size);
      await expect(statusOf(canvasElement)).toHaveTextContent('tagged: false');
    } finally {
      restore();
    }
    grid.focusCell(0, 'id');
  },
};

// ── The notice of an export from the menu ────────────────────────────────────

const READINGS = 200000;
const sayStart = (event) => {
  const { format, rowCount, pageCount, truncated } = event.detail;
  const count = new Intl.NumberFormat('en-US');
  setStatus(
    event.currentTarget,
    `Export starts: ${format}, ${count.format(rowCount)} rows${pageCount ? `, about ${count.format(pageCount)} pages` : ''}${truncated ? ', more than the file will hold' : ''}`,
  );
};

export const ExportNotice = {
  name: 'Export from the menu: progress and Cancel',
  parameters: {
    docs: {
      description: {
        story:
          'An export started from the cell context menu (right click, **Export**) has no code of the page around it, so the grid shows what it does itself: when the export still runs after 0.4 seconds, a small notice over the last rows shows the format, the rows written so far, a progress bar and a **Cancel** button. It takes no focus; **Escape** in a cell cancels as well. A cancelled export saves no file, fires no `ae-grid-export` and is announced as "Export cancelled". When a limit cut the file short (a PDF holds 2,000 pages by default, and these 200,000 rows need more), the notice stays with that sentence and a **Close** button. `ae-grid-export-start` fires before any export, with the rows it is about to read. Exports that code starts show no notice: use `ae-grid-export-progress` and `signal` there.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <ae-grid
        aria-label="Meter readings"
        style=${gridHeight}
        locale="en-US"
        .columns=${readingColumns}
        .data=${createReadings(READINGS)}
        @ae-grid-export-start=${sayStart}
        @ae-grid-export=${(event) =>
          setStatus(event.currentTarget, `Exported: ${event.detail.format}`)}
      ></ae-grid>
      <p data-grid-status style=${statusStyle}>
        Right click a cell, choose Export, then PDF (current view)
      </p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const notice = () => part(grid, 'export-progress');
    const exported = [];
    const count = (event) => exported.push(event.detail);
    grid.addEventListener('ae-grid-export', count);
    const saved = [];
    const restore = replaceDownloads(saved);
    // The export deflates its pages; while that is held, the export cannot finish, so the
    // notice and Cancel are met whatever the speed of the machine. Every hold is released
    // when the play ends, however it ends: compression that stays held would be held for
    // the stories that run after this one in the same document.
    const holds = [];
    const startsPdf = async () => {
      const hold = holdCompression();
      holds.push(hold);
      const started = nextEvent(grid, 'ae-grid-export-start');
      await expect(grid.openContextMenu(0, 'site')).toBe(true);
      await waitFor(() => expect(menuItem(grid, 'Export', 'context-menu')).toBeTruthy());
      await userEvent.click(menuItem(grid, 'Export', 'context-menu'));
      await waitFor(() => expect(menuItem(grid, 'PDF (current view)', 'submenu')).toBeTruthy());
      await userEvent.click(menuItem(grid, 'PDF (current view)', 'submenu'));
      return { hold, detail: await started };
    };
    try {
      // Before a row is read the grid says what the export is about to do: all rows, far
      // more pages than the 2,000 a PDF holds by default.
      const first = await startsPdf();
      await expect(first.detail).toMatchObject({
        format: 'pdf',
        rowCount: READINGS,
        columnCount: 3,
        truncated: true,
      });
      await expect(first.detail.pageCount).toBeGreaterThan(2000);

      // The notice comes after 0.4 s: a dialog named Export, with text, a bar and Cancel.
      await waitFor(() => expect(notice()).toBeTruthy(), { timeout: 5000 });
      await expect(notice()).toHaveAttribute('role', 'dialog');
      await expect(notice()).toHaveAccessibleName('Export');
      await expect(part(grid, 'export-progress-text')).toHaveTextContent('Exporting to PDF');
      await expect(part(grid, 'export-progress-bar')).toBeInstanceOf(HTMLProgressElement);
      await expect(announced()).toBe('Exporting to PDF. Press Escape to cancel.');
      // It takes no focus: the active cell keeps it.
      await expect(focusedElement()).toBe(grid.getCellElement(0, 'site'));

      // Cancel: no file, no `ae-grid-export`, and the grid says so. The notice goes at once,
      // while the page that was being deflated is still held, and focus is back in the cell.
      await userEvent.click(part(grid, 'export-cancel'));
      await expect(notice()).toBeNull();
      await expect(announced()).toBe('Export cancelled');
      await expect(focusedElement()).toBe(grid.getCellElement(0, 'site'));
      first.hold.restore();

      // Escape in a cell cancels a running export as well.
      const second = await startsPdf();
      await waitFor(() => expect(notice()).toBeTruthy(), { timeout: 5000 });
      await userEvent.keyboard('{Escape}');
      await expect(notice()).toBeNull();
      await expect(announced()).toBe('Export cancelled');
      second.hold.restore();
      await expect(saved).toEqual([]);
      await expect(exported).toEqual([]);
    } finally {
      // The newest first: each puts back what it found.
      for (const hold of holds.reverse()) hold.restore();
      restore();
      grid.removeEventListener('ae-grid-export', count);
    }
  },
};

// ── Limits and a refusal ─────────────────────────────────────────────────────

const refusing = new WeakSet();
const sayLimit = (event) => {
  const { pageCount, truncated } = event.detail;
  const refused = truncated && refusing.has(event.currentTarget);
  if (refused) event.preventDefault();
  storyOf(event.currentTarget).querySelector('[data-start]').textContent =
    `Before the export: about ${new Intl.NumberFormat('en-US').format(pageCount)} pages, cut short: ${truncated}${refused ? ', refused' : ''}`;
};
const runPdf = (options) => async (event) => {
  const grid = gridOf(event);
  try {
    const blob = await grid.exportPdf(options);
    setStatus(grid, `Saved ${blob.size} bytes`);
  } catch (error) {
    setStatus(grid, `No file: ${error.name}`);
  }
};

export const PdfLimits = {
  name: 'PDF page limit and a refusal',
  parameters: {
    docs: {
      description: {
        story:
          'A PDF is read and printed, so it holds at most **2,000 pages** unless `maxPages` asks for another number (1 to 50,000). Rows that would need more pages are left out, and the export says so: `truncated` in `ae-grid-export`, an announcement, and a console warning when the call gave no `maxPages` (an export from the menu shows a notice instead). Before a file is built the grid fires the cancelable **`ae-grid-export-start`** with `{ format, rowCount, columnCount, truncated }` and, for a PDF, `pageCount`: the pages the rows would take whatever `maxPages` is. Nothing has been read at that point. `preventDefault()` stops the export, and its promise rejects with an `AbortError`: this is where a page asks first, or refuses a file that would be cut short, as the switch here does.',
      },
    },
  },
  render: () => html`
    <div data-grid-story style=${storyStyle}>
      <div style=${toolbarStyle}>
        <ae-button
          size="sm"
          variant="secondary"
          @click=${runPdf({ maxPages: 3, downloadFileName: 'readings' })}
        >
          PDF of at most 3 pages
        </ae-button>
        <ae-button size="sm" variant="secondary" @click=${runPdf({ downloadFileName: 'readings' })}>
          PDF with the default limit
        </ae-button>
        <label
          style="display: inline-flex; align-items: center; gap: 6px; font-size: 0.875rem; color: var(--ae-text-primary);"
        >
          <input
            type="checkbox"
            @change=${(event) => {
              const grid = gridOf(event);
              if (event.currentTarget.checked) refusing.add(grid);
              else refusing.delete(grid);
            }}
          />
          Refuse a file that would be cut short
        </label>
      </div>
      <ae-grid
        aria-label="Meter readings to print"
        style=${gridHeight}
        locale="en-US"
        .columns=${readingColumns}
        .data=${createReadings(READINGS)}
        @ae-grid-export-start=${sayLimit}
        @ae-grid-export=${(event) => {
          const { pageCount, rowCount, truncated } = event.detail;
          storyOf(event.currentTarget).querySelector('[data-done]').textContent =
            `The file: ${pageCount} pages, ${rowCount} rows, cut short: ${truncated}`;
        }}
      ></ae-grid>
      <p data-start style=${statusStyle}>Before the export: nothing asked yet</p>
      <p data-done style=${statusStyle}>The file: none yet</p>
      <p data-grid-status style=${statusStyle}>Nothing saved yet</p>
    </div>
  `,
  play: async ({ canvasElement }) => {
    const grid = gridIn(canvasElement);
    await grid.whenIdle();
    const before = canvasElement.querySelector('[data-start]');
    const file = canvasElement.querySelector('[data-done]');
    const saved = [];
    const restore = replaceDownloads(saved);
    try {
      // Three pages: the start event tells what all rows would take, the file holds three.
      let started = nextEvent(grid, 'ae-grid-export-start');
      let done = nextEvent(grid, 'ae-grid-export');
      await userEvent.click(button(canvasElement, 'PDF of at most 3 pages'));
      const asked = await started;
      await expect(asked).toMatchObject({
        format: 'pdf',
        rowCount: READINGS,
        columnCount: 3,
        truncated: true,
      });
      await expect(asked.pageCount).toBeGreaterThan(2000);
      const written = await done;
      await expect(written).toMatchObject({ format: 'pdf', pageCount: 3, truncated: true });
      await expect(written.rowCount).toBeLessThan(READINGS);
      await waitFor(() => expect(saved).toHaveLength(1));
      await expect(saved[0].name).toBe('readings.pdf');
      await expect(await headOf(saved[0].blob)).toMatch(/^%PDF-1\.[45]$/);
      await expect(file).toHaveTextContent(`The file: 3 pages, ${written.rowCount} rows`);
      await waitFor(() => expect(statusOf(canvasElement)).toHaveTextContent(/^Saved \d+ bytes$/));

      // The default limit is 2,000 pages, so these rows would be cut short. The page refuses
      // such a file before anything is read: the promise rejects, nothing is saved.
      await userEvent.click(canvasElement.querySelector('input[type="checkbox"]'));
      started = nextEvent(grid, 'ae-grid-export-start');
      await userEvent.click(button(canvasElement, 'PDF with the default limit'));
      await expect(await started).toMatchObject({ truncated: true, pageCount: asked.pageCount });
      await waitFor(() => expect(statusOf(canvasElement)).toHaveTextContent('No file: AbortError'));
      await expect(before).toHaveTextContent('cut short: true, refused');
      await expect(saved).toHaveLength(1);
      await expect(file).toHaveTextContent('The file: 3 pages');
    } finally {
      restore();
    }
    grid.focusCell(0, 'site');
  },
};
