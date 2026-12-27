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
