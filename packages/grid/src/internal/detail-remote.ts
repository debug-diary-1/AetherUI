/**
 * Server slice: the content of details that a server delivers (`detail.remote`).
 *
 * A detail is asked for when it is first drawn, through the same door as rows
 * (`ae-grid-rows-request` with `detailOf`, answered by `provideRows()` / `failRows()`); the remote
 * layer owns that door (`RemoteLayer.askRows`), so the page has one place to fetch from, and a
 * request that is not answered expires like any other. What arrived is kept by row id, the least
 * recently shown going first, so a detail that is closed and opened again, or scrolled away and
 * back, is not read again.
 *
 * This module holds the states and nothing else: the detail layer draws them.
 */
import type { AeGridRowId } from '../types.js';
import { warn } from './warn.js';

/** Most rows one detail takes; the rest of an answer is cut. */
export const MAX_DETAIL_ROWS = 10_000;
export const DEFAULT_DETAIL_CACHE = 50;
export const MAX_DETAIL_CACHE = 500;
const MAX_MESSAGE = 300;

type Row = Record<string, unknown>;

/** How a request leaves the grid, and how it is given up. */
export interface DetailRequester {
  ask(
    extra: Record<string, unknown>,
    handler: { done(response: unknown): boolean; failed(message: string): void },
  ): number;
  cancel(requestId: number): void;
}

export type DetailState =
  | { state: 'loading'; request: number }
  | { state: 'loaded'; rows: Row[] }
  /** `message`: what the page said with `failRows()`, or '' for none. */
  | { state: 'error'; message: string };

export class DetailLoader {
  /** By row id, least recently shown first. */
  private readonly entries = new Map<AeGridRowId, DetailState>();
  limit = DEFAULT_DETAIL_CACHE;

  constructor(
    private readonly requester: () => DetailRequester | null,
    /** A detail arrived or failed. */
    private readonly changed: (id: AeGridRowId, state: DetailState) => void,
    /** What a detail says when the answer held no rows at all (a wrong shape). */
    private readonly noRows: () => string,
  ) {}

  /** What is known about a row's detail, without asking for it. */
  peek(id: AeGridRowId): DetailState | undefined {
    return this.entries.get(id);
  }

  /** The detail of a row, asked for now when it is neither here nor on its way. */
  get(id: AeGridRowId, keep: (id: AeGridRowId) => boolean): DetailState {
    const known = this.entries.get(id);
    if (known) {
      // Shown last: the last to go.
      this.entries.delete(id);
      this.entries.set(id, known);
      // Details that were on display together may be more than are kept: the rest goes now.
      this.trim((other) => other === id || keep(other));
      return known;
    }
    return this.load(id, keep);
  }

  private load(id: AeGridRowId, keep: (id: AeGridRowId) => boolean): DetailState {
    const requester = this.requester();
    let entry: DetailState;
    let request = 0;
    if (requester) {
      request = requester.ask(
        { detailOf: id, startRow: 0, endRow: MAX_DETAIL_ROWS },
        {
          done: (response) => this.arrived(id, request, response),
          failed: (message) => this.failed(id, request, message),
        },
      );
    }
    // No way to ask, or too many requests are open already.
    if (request === 0) entry = { state: 'error', message: '' };
    else entry = { state: 'loading', request };
    this.entries.delete(id);
    this.entries.set(id, entry);
    // The one that was just asked for is about to be drawn: it never goes.
    this.trim((other) => other === id || keep(other));
    return entry;
  }

  private arrived(id: AeGridRowId, request: number, response: unknown): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.state !== 'loading' || entry.request !== request) return false;
    const list =
      response !== null && typeof response === 'object'
        ? (response as { rows?: unknown }).rows
        : undefined;
    if (!Array.isArray(list)) {
      warn('provideRows() needs { rows: [...] } for a detail; the detail is shown as failed');
      this.set(id, { state: 'error', message: this.noRows() });
      return false;
    }
    if (list.length > MAX_DETAIL_ROWS) {
      warn(`provideRows(): a detail takes at most ${MAX_DETAIL_ROWS} rows; the rest was ignored`);
    }
    const rows: Row[] = [];
    let odd = false;
    for (const row of list.slice(0, MAX_DETAIL_ROWS) as unknown[]) {
      if (row !== null && typeof row === 'object' && !Array.isArray(row)) rows.push(row as Row);
      else odd = true;
    }
    if (odd) warn('provideRows(): rows of a detail that are not objects were left out');
    this.set(id, { state: 'loaded', rows });
    return true;
  }

  private failed(id: AeGridRowId, request: number, message: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.state !== 'loading' || entry.request !== request) return;
    this.set(id, { state: 'error', message: String(message ?? '').slice(0, MAX_MESSAGE) });
  }

  private set(id: AeGridRowId, entry: DetailState): void {
    this.entries.delete(id);
    this.entries.set(id, entry);
    this.changed(id, entry);
  }

  /** Ask again: after an error, or because the server's data changed. */
  reload(id: AeGridRowId, keep: (id: AeGridRowId) => boolean): DetailState {
    this.release(id, true);
    return this.load(id, keep);
  }

  /**
   * A detail was closed (or is let go): a request that is on its way is given up. What arrived
   * is kept unless `forget`.
   */
  release(id: AeGridRowId, forget = false): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.state === 'loading') {
      this.requester()?.cancel(entry.request);
      this.entries.delete(id);
    } else if (forget || entry.state === 'error') {
      this.entries.delete(id);
    }
  }

  /** Forget everything; requests on their way are given up. */
  clear(): void {
    for (const [, entry] of this.entries) {
      if (entry.state === 'loading') this.requester()?.cancel(entry.request);
    }
    this.entries.clear();
  }

  /** The ids of what is here or on its way. */
  ids(): AeGridRowId[] {
    return [...this.entries.keys()];
  }

  /** Keep at most `limit` details: the least recently shown go, never one that is drawn. */
  private trim(keep: (id: AeGridRowId) => boolean): void {
    if (this.entries.size <= this.limit) return;
    for (const [id, entry] of this.entries) {
      if (this.entries.size <= this.limit) break;
      if (keep(id)) continue;
      if (entry.state === 'loading') this.requester()?.cancel(entry.request);
      this.entries.delete(id);
    }
  }
}
