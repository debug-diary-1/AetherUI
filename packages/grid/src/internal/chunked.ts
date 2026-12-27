/**
 * Cooperative time slicing for work that walks many rows (copy and export of a million rows).
 * The work runs in slices of a few milliseconds and gives the event loop a turn between them, so
 * input, rendering and timers keep running.
 */

/** The error an aborted operation rejects with. */
export function abortError(): Error {
  try {
    return new DOMException('The operation was aborted', 'AbortError');
  } catch {
    const error = new Error('The operation was aborted');
    error.name = 'AbortError';
    return error;
  }
}

let channel: MessageChannel | null = null;
const waiting: Array<() => void> = [];

/** Resolve in a later task. A message task has no minimum delay, unlike a nested timeout. */
function nextTask(useTimer: boolean): Promise<void> {
  return new Promise((resolve) => {
    if (useTimer || typeof MessageChannel === 'undefined') {
      setTimeout(resolve, 0);
      return;
    }
    if (!channel) {
      channel = new MessageChannel();
      channel.port1.onmessage = () => waiting.shift()?.();
    }
    waiting.push(resolve);
    channel.port2.postMessage(0);
  });
}

const now = (): number => (typeof performance === 'undefined' ? Date.now() : performance.now());

/**
 * `work`, or a rejection with an `AbortError` as soon as the signal aborts, whichever is first.
 * `onAbort` is where the work is told to stop (a stream is cancelled); what it does after that,
 * a late rejection included, is nobody's business any more. The listener on the signal goes
 * when the work ends: thousands of pieces of one export share one signal.
 */
export function abortable<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
  onAbort?: () => void,
): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const stop = (): void => {
      signal.removeEventListener('abort', stop);
      try {
        onAbort?.();
      } finally {
        reject(abortError());
      }
    };
    work.then(
      (value) => {
        signal.removeEventListener('abort', stop);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', stop);
        reject(error);
      },
    );
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop);
  });
}

/** Bytes that are gathered before they are handed to the browser as one `Blob`. */
const FILE_PIECE = 4 * 1024 * 1024;
/** The buffer a file starts with: most exports are small. */
const FIRST_PIECE = 256 * 1024;
const encoder = new TextEncoder();

/**
 * The bytes of a file that is written piece by piece, handed over as they come. A `Blob` made
 * from hundreds of megabytes of strings or arrays at the end of an export is one task of that
 * size (the strings are encoded, the arrays copied, all at once), and until then the page
 * holds every piece. Here the bytes are gathered in a buffer of some megabytes; each time it is
 * full it becomes a `Blob`, which copies it and which the browser keeps outside the page's
 * memory. The file is a `Blob` of those: made in no time, with the same bytes in the same
 * order.
 *
 * **Every piece is gathered in a buffer of its own.** The bytes of a `Blob` are given back when
 * the garbage collector finds the `Blob` unused, and by nothing else: there is no way to close
 * one. The collector runs when the memory it counts has grown, and it does not count what a
 * `Blob` holds. A writer that fills one buffer again and again adds nothing it counts, so on a
 * page that makes little other garbage no collection comes, the files of earlier exports stay
 * in the browser's store although nothing refers to them, and after two gigabytes of them a
 * browser that keeps them in memory has no room for the next (the `Blob` is made all the same,
 * with its size, and cannot be read). A buffer that is let go when its piece is handed over is
 * garbage of the size of the piece: the collector then sees a file grow at about the rate the
 * store does, and collects, which takes the files nobody holds with it.
 */
export class FileParts {
  private parts: BlobPart[] = [];
  private buffer: Uint8Array | null = null;
  private used = 0;

  /** The buffer with room for `bytes` more, or null when no buffer holds that many. */
  private room(bytes: number): Uint8Array | null {
    if (bytes > FILE_PIECE) return null;
    let buffer = this.buffer;
    if (buffer && this.used + bytes > buffer.length) {
      this.fold();
      buffer = null;
    }
    if (!buffer) {
      const large = this.parts.length > 0 || bytes > FIRST_PIECE;
      buffer = this.buffer = new Uint8Array(large ? FILE_PIECE : FIRST_PIECE);
    }
    return buffer;
  }

  /** Append bytes. They are copied: the array may be used again. */
  add(bytes: Uint8Array): void {
    const buffer = this.room(bytes.length);
    if (!buffer) {
      // Larger than the buffer: a part of its own, in its place.
      this.fold();
      this.parts.push(new Blob([bytes as BlobPart]));
      return;
    }
    buffer.set(bytes, this.used);
    this.used += bytes.length;
  }

  /**
   * Append text as UTF-8. Call it with whole records: a text is encoded by itself, so a
   * surrogate pair must not be split between two calls.
   */
  text(text: string): void {
    // A character is three bytes at most (a pair of surrogates is four for two).
    const buffer = this.room(text.length * 3);
    if (!buffer) {
      this.fold();
      this.parts.push(new Blob([encoder.encode(text) as BlobPart]));
      return;
    }
    this.used += encoder.encodeInto(text, buffer.subarray(this.used)).written;
  }

  /**
   * Room for up to `bytes` more, to be written by the caller: the buffer, in which they go at
   * `mark`, after which `wrote(count)` says how many there were. Null when no buffer holds that
   * many (the caller then goes through `add` or `text`).
   */
  reserve(bytes: number): Uint8Array | null {
    return this.room(bytes);
  }

  get mark(): number {
    return this.used;
  }

  wrote(count: number): void {
    this.used += count;
  }

  private fold(): void {
    if (this.used === 0 || !this.buffer) return;
    this.parts.push(new Blob([this.buffer.subarray(0, this.used) as BlobPart]));
    this.used = 0;
    // The constructor copied the bytes. The buffer is not used again: see the class.
    this.buffer = null;
  }

  /**
   * Everything that was added, in order, as the parts of one `Blob`. What the buffer holds at
   * the end is a part as it is (a file of less than the buffer is that one part). The parts
   * are the caller's from here on: nothing of them is kept.
   */
  finish(): BlobPart[] {
    const parts = this.parts;
    if (this.buffer && this.used > 0) parts.push(this.buffer.subarray(0, this.used) as BlobPart);
    this.parts = [];
    this.buffer = null;
    this.used = 0;
    return parts;
  }
}

/**
 * The file of an export: one `Blob` of its parts, which are let go (the `Blob` holds what it
 * needs of them). A browser that has no room left for the bytes makes the `Blob` all the same,
 * with the right size, and fails when it is read. So the last byte is read here: the read
 * waits until the browser has taken every part, and rejects when it could not. The export
 * then fails instead of handing over a file nobody can read or save.
 */
export async function fileOf(parts: BlobPart[], type: string): Promise<Blob> {
  const blob = new Blob(parts, { type });
  parts.length = 0;
  if (blob.size === 0) return blob;
  try {
    await blob.slice(blob.size - 1).arrayBuffer();
  } catch {
    throw new Error(
      `[ae-grid] the browser could not keep the exported file of ${blob.size} bytes: it has no room left for it`,
    );
  }
  return blob;
}

export class Slicer {
  private start = now();
  private pauses = 0;

  /** `budget` is the length of one slice in milliseconds. */
  constructor(
    private readonly signal: AbortSignal | undefined,
    private readonly budget = 10,
  ) {
    this.check();
  }

  private check(): void {
    if (this.signal && this.signal.aborted) throw abortError();
  }

  /** Whether the current slice has used its time. */
  get due(): boolean {
    return now() - this.start >= this.budget;
  }

  /** End the slice: let other tasks run, then start a new one. Rejects when the signal aborted. */
  async pause(): Promise<void> {
    // Every fourth pause goes through the timer queue so that timers are never starved.
    await nextTask(++this.pauses % 4 === 0);
    this.check();
    this.start = now();
  }
}
