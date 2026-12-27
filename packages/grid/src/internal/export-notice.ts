/**
 * An export that a person started from the grid's own menu: what it is doing, and a way to stop
 * it. A page that exports from code has the `signal` option and the progress events and shows
 * what it likes; the person who chose "Export" in the menu has only the grid, so the grid shows
 * the progress itself, for every format alike.
 *
 * The notice appears when an export is still running after a moment (a small one never shows
 * it): the format, the rows written so far, a progress bar and a Cancel button. Escape from a
 * cell cancels too. It takes no focus. An export that a limit cut short leaves the notice open
 * with what was written, until it is closed: a file that is not whole is said where it is seen,
 * not only to assistive technology. See INTERNALS.md, "Exports from the menu".
 */
import type {
  AeGridExportEventDetail,
  AeGridExportProgressEventDetail,
  AeGridExportStartEventDetail,
} from '../types.js';
import { announce } from './announce.js';
import type { GridHost } from './contracts.js';
import { h as make, openPopup } from './popup.js';
import type { Popup } from './popup.js';

/** An export that ends sooner than this shows no notice (ms). */
export const EXPORT_NOTICE_DELAY = 400;

type Format = AeGridExportEventDetail['format'];

interface Running {
  format: Format;
  abort: AbortController;
  timer: number;
  /** When it began (`performance.now()`). */
  since: number;
  rowsDone: number;
  rowCount: number;
  /** A limit will cut the file short (`ae-grid-export-start`): how many rows it holds is open. */
  open: boolean;
  /** What `ae-grid-export` said when the file was written. */
  done: AeGridExportEventDetail | null;
}

export interface ExportNotice {
  /**
   * Run an export for the person at the grid: `start` gets the signal that Cancel aborts. An
   * export that still runs is stopped first: the menu writes one file at a time.
   */
  run(format: Format, start: (signal: AbortSignal) => Promise<unknown>): void;
  /** Escape from a cell while an export runs or its notice shows. */
  escape(): boolean;
  /** The grid leaves the document: the export stops with it. */
  disconnect(): void;
}

export function exportNotice(hostOf: () => GridHost | null): ExportNotice {
  let running: Running | null = null;
  let popup: Popup | null = null;
  let text: HTMLElement | null = null;
  let bar: HTMLProgressElement | null = null;
  let button: HTMLButtonElement | null = null;
  /** The notice shows the end of an export (cut short), not one that runs. */
  let ended = false;
  /** The notice is where its text and the grid want it. */
  let placed = false;
  /** Watches the size of the grid while the notice shows. */
  let resized: ResizeObserver | null = null;
  let listening: HTMLElement | null = null;

  const label = (format: Format) => format.toUpperCase();

  function number(h: GridHost, value: number): string {
    return value.toLocaleString(h.locale || undefined);
  }

  /**
   * Take the notice away. Focus that was in it (on Cancel or Close, by a press or by Tab) goes
   * back to the cell it came from: the button is gone, and focus must not fall out of the grid.
   */
  function close(): void {
    const open = popup;
    popup = null;
    text = bar = button = null;
    ended = false;
    resized?.disconnect();
    resized = null;
    if (!open) return;
    const root = open.el.getRootNode() as ShadowRoot | Document;
    const held = open.el.contains(root.activeElement);
    open.close(false);
    const h = hostOf();
    const active = h?.active;
    if (held && h && active) h.setActive(active.row, active.col.col.id, true, false);
  }

  function progressText(h: GridHost, run: Running): string {
    const format = label(run.format);
    if (run.rowCount <= 0) return h.msg('exportStarting', { format });
    const done = number(h, run.rowsDone);
    return run.open
      ? h.msg('exportProgressRows', { format, done })
      : h.msg('exportProgress', { format, done, total: number(h, run.rowCount) });
  }

  function paint(): void {
    const h = hostOf();
    const run = running;
    if (!h || !run || !text || !bar) return;
    const said = progressText(h, run);
    if (said !== text.textContent) {
      text.textContent = said;
      // A longer count makes the notice wider: it is placed again, or it grows over the
      // inline end of the grid.
      placed = false;
    }
    if (run.open) {
      // No value: the bar shows that work goes on, not how far it is.
      bar.removeAttribute('value');
    } else {
      bar.max = Math.max(1, run.rowCount);
      bar.value = Math.min(run.rowsDone, bar.max);
    }
    place();
  }

  /** Put the notice where its text and the grid, as they are now, want it. */
  function place(): void {
    if (placed || !popup) return;
    placed = true;
    popup.reposition();
  }

  /** A header cell owns the popup: the grid may only own rows and cells. */
  function ownerCell(h: GridHost): HTMLElement | null {
    const layout = h.layout;
    for (const laid of [...layout.left, ...layout.right, ...layout.center]) {
      const cell = h.cellElement(-1, laid.col.id);
      if (cell) return cell;
    }
    return null;
  }

  function show(run: Running, said = true): void {
    const h = hostOf();
    if (!h || popup) return;
    const cell = ownerCell(h);
    if (!cell) return;
    const content = make('div', 'export-notice-content');
    text = make('span', 'export-notice-text', { part: 'export-progress-text' });
    bar = make('progress', 'export-notice-bar', {
      part: 'export-progress-bar',
      'aria-label': h.msg('exportProgressLabel'),
    });
    button = make(
      'button',
      'popup-button export-notice-button',
      { part: 'popup-button export-cancel', type: 'button' },
      h.msg('exportCancel'),
    );
    button.addEventListener('click', () => {
      if (ended) close();
      else cancel();
    });
    content.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      escape();
    });
    content.append(text, bar, button);
    const grid = h.element;
    popup = openPopup({
      hostCell: cell,
      // Over the last rows of the grid, at its inline end.
      anchor: () => {
        const box = grid.getBoundingClientRect();
        const height = popup ? popup.el.offsetHeight : 40;
        return new DOMRect(box.left + 8, box.bottom - height - 12, Math.max(0, box.width - 16), 0);
      },
      role: 'dialog',
      label: h.msg('exportProgressLabel'),
      part: 'export-progress',
      content,
      rtl: getComputedStyle(grid).direction === 'rtl',
      persistent: true,
      alignEnd: true,
      maxWidth: () => grid.getBoundingClientRect().width,
      // Never over an edge of the grid, whatever its texts are and however they grow.
      bounds: () => grid.getBoundingClientRect(),
      onClose: () => {
        popup = null;
        text = bar = button = null;
        resized?.disconnect();
        resized = null;
      },
    });
    popup.el.classList.add('export-notice');
    placed = false;
    paint();
    place();
    // The popup follows the window by itself; a grid that changes size in a window that does
    // not (a side panel opens) moves the notice too.
    if (typeof ResizeObserver !== 'undefined') {
      resized = new ResizeObserver(() => {
        placed = false;
        place();
      });
      resized.observe(grid);
    }
    if (said) announce(h.msg('exportProgressAnnounce', { format: label(run.format) }));
  }

  /**
   * The person stops the export: its promise rejects, and no file is saved. The notice goes now
   * and "cancelled" is said now, whatever the export is in the middle of: nothing of it is
   * waited for. (The export is no longer `running`, so its rejection is not announced again.)
   */
  function cancel(): void {
    const run = running;
    if (!run) return;
    running = null;
    clearTimeout(run.timer);
    run.abort.abort();
    close();
    const h = hostOf();
    if (h) announce(h.msg('exportCancelled'));
  }

  function escape(): boolean {
    if (running && popup) {
      cancel();
      return true;
    }
    if (popup && ended) {
      close();
      return true;
    }
    return false;
  }

  const onProgress = (event: Event): void => {
    const detail = (event as CustomEvent<AeGridExportProgressEventDetail>).detail;
    const run = running;
    if (!run || !detail || detail.operation !== run.format) return;
    run.rowsDone = detail.rowsDone;
    run.rowCount = detail.rowCount;
    // The export's own tasks can keep a timer waiting: the progress shows the notice as well.
    if (!popup && performance.now() - run.since >= EXPORT_NOTICE_DELAY) show(run);
    paint();
  };

  const onStart = (event: Event): void => {
    const detail = (event as CustomEvent<AeGridExportStartEventDetail>).detail;
    if (running && detail && detail.format === running.format) running.open = detail.truncated;
  };

  const onExport = (event: Event): void => {
    const detail = (event as CustomEvent<AeGridExportEventDetail>).detail;
    if (running && detail && detail.format === running.format) running.done = detail;
  };

  function listen(h: GridHost): void {
    if (listening === h.element) return;
    listening?.removeEventListener('ae-grid-export-start', onStart);
    listening?.removeEventListener('ae-grid-export-progress', onProgress);
    listening?.removeEventListener('ae-grid-export', onExport);
    listening = h.element;
    listening.addEventListener('ae-grid-export-start', onStart);
    listening.addEventListener('ae-grid-export-progress', onProgress);
    listening.addEventListener('ae-grid-export', onExport);
  }

  function settle(run: Running, error: unknown): void {
    if (running !== run) return;
    running = null;
    clearTimeout(run.timer);
    const h = hostOf();
    if (!h) {
      close();
      return;
    }
    if (error !== undefined) {
      close();
      // Stopped by the person: `cancel()` said so, and that export does not come here. Stopped
      // by the page (`ae-grid-export-start` was cancelled): the page says what it wants.
      // Anything else is a failure.
      if (!(error instanceof Error && error.name === 'AbortError')) {
        announce(h.msg('contextExportFailed'));
      }
      return;
    }
    const done = run.done;
    if (!done || !done.truncated) {
      close();
      return;
    }
    // A file that a limit cut short: the notice stays, and says so where it can be seen.
    // (What it says was announced when the file was written.)
    show(run, false);
    if (!popup || !text || !bar || !button) return;
    ended = true;
    text.textContent = h.msg('exportTruncated', {
      count: number(h, done.rowCount),
      format: label(run.format),
    });
    bar.hidden = true;
    button.textContent = h.msg('exportClose');
    placed = false;
    place();
  }

  return {
    run(format, start) {
      const h = hostOf();
      if (!h) return;
      if (running) running.abort.abort();
      close();
      listen(h);
      const run: Running = {
        format,
        abort: new AbortController(),
        timer: 0,
        since: performance.now(),
        rowsDone: 0,
        rowCount: 0,
        open: false,
        done: null,
      };
      running = run;
      run.timer = window.setTimeout(() => {
        if (running === run) show(run);
      }, EXPORT_NOTICE_DELAY);
      start(run.abort.signal).then(
        () => settle(run, undefined),
        (error: unknown) => settle(run, error ?? new Error('export failed')),
      );
    },

    escape,

    disconnect() {
      const run = running;
      running = null;
      if (run) {
        clearTimeout(run.timer);
        run.abort.abort();
      }
      close();
    },
  };
}
