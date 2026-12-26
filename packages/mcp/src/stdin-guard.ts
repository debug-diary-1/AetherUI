import { Transform } from 'node:stream';
import type { TransformCallback } from 'node:stream';

const MIB = 1024 * 1024;
/** The longest request line the server reads, in bytes, unless the host sets another limit. */
export const DEFAULT_MAX_REQUEST_BYTES = 32 * MIB;
export const MIN_MAX_REQUEST_BYTES = 1024;
/** V8 cannot hold a longer line as one string. */
export const MAX_MAX_REQUEST_BYTES = 256 * MIB;
/**
 * Keys one object in a request may have before the request is refused unread. The validator
 * allows 1,000 and answers anything up to this with its own issue; beyond it, parsing alone
 * would take longer than any valid request does.
 */
export const MAX_REQUEST_OBJECT_KEYS = 100_000;
/**
 * Bytes of answers that may wait for the client to read them. Past this the server stops
 * reading requests until the client has taken what is waiting, so a client that sends
 * requests and reads nothing fills its own pipe instead of the server's memory.
 */
export const MAX_PENDING_OUTPUT_BYTES = 16 * MIB;
/** Bytes kept from each end of a refused line, to find the id of the request. */
const EDGE = 4096;

const NEWLINE = Buffer.from('\n');
const QUOTE = 0x22;
const BACKSLASH = 0x5c;

/** Where the answers go, as far as the guard needs to know. */
export interface OutputGate {
  /** Bytes written and not yet taken by the reader. */
  pending(): number;
  /** Calls back once the reader has taken everything that was waiting, or is gone. */
  whenDrained(callback: () => void): void;
}

export type RefusalReason = 'too-large' | 'too-many-keys';
export interface Refusal {
  /** The id of the refused request, or null when the line does not show one. */
  id: string | number | null;
  reason: RefusalReason;
}

/** Reads the request size limit a host set in the environment. Throws when it cannot be used. */
export function readMaxRequestBytes(value: string | undefined): number {
  if (value === undefined || value === '') return DEFAULT_MAX_REQUEST_BYTES;
  const bytes = /^\d{1,12}$/.test(value) ? Number(value) : Number.NaN;
  if (!(bytes >= MIN_MAX_REQUEST_BYTES && bytes <= MAX_MAX_REQUEST_BYTES)) {
    throw new RangeError(
      `AETHERUI_MCP_MAX_REQUEST_BYTES must be a whole number of bytes from ${MIN_MAX_REQUEST_BYTES} to ${MAX_MAX_REQUEST_BYTES} (256 MiB).`,
    );
  }
  return bytes;
}

export const formatBytes = (bytes: number): string =>
  bytes % MIB === 0 ? `${bytes / MIB} MiB` : `${bytes} bytes`;

/** The index after the string that opens at `start`, or the length of `line` if it never closes. */
function endOfString(line: Buffer, start: number): number {
  for (let from = start + 1; ;) {
    const quote = line.indexOf(QUOTE, from);
    if (quote === -1) return line.length;
    let escapes = 0;
    while (line[quote - 1 - escapes] === BACKSLASH) escapes += 1;
    if (escapes % 2 === 0) return quote + 1;
    from = quote + 1;
  }
}

/**
 * Finds what would make a request expensive to parse, in one pass over its bytes and without
 * building anything: an object with more than `MAX_REQUEST_OBJECT_KEYS` keys. That is far
 * beyond what the validator accepts, so a request that passes is answered by the tool itself,
 * with the validator's own issues. Deep nesting needs no such check: it parses in linear time
 * and the validator stops at its depth limit.
 */
export function scanRequest(line: Buffer): RefusalReason | undefined {
  /** Commas seen in each open container; -1 marks a list, whose length the validator limits. */
  const commas: number[] = [];
  for (let index = 0; index < line.length; index += 1) {
    switch (line[index]) {
      case QUOTE:
        index = endOfString(line, index) - 1;
        break;
      case 0x7b: // {
      case 0x5b: // [
        commas.push(line[index] === 0x7b ? 0 : -1);
        break;
      case 0x7d: // }
      case 0x5d: // ]
        commas.pop();
        break;
      case 0x2c: {
        const top = commas.length - 1;
        if (top >= 0 && commas[top] >= 0 && (commas[top] += 1) >= MAX_REQUEST_OBJECT_KEYS) {
          return 'too-many-keys';
        }
        break;
      }
      default:
    }
  }
  return undefined;
}

const ID_VALUE = String.raw`(-?\d{1,16}|"(?:[^"\\]|\\.){0,200}")`;
const ID_AT_END = new RegExp(String.raw`,\s*"id"\s*:\s*${ID_VALUE}\s*\}\s*$`);
const ID_VALUE_AT_START = new RegExp(String.raw`^\s*:\s*${ID_VALUE}\s*[,}]`);

function parseId(text: string): string | number | null {
  try {
    const id: unknown = JSON.parse(text);
    return typeof id === 'string' || (typeof id === 'number' && Number.isSafeInteger(id))
      ? id
      : null;
  } catch {
    return null;
  }
}

/**
 * The id of a request, read from the first and last bytes of its line: a top-level `"id"`
 * member near the start, or the last member before the closing brace. An `"id"` inside the
 * parameters is not the request id.
 */
export function requestId(head: Buffer, tail: Buffer): string | number | null {
  let depth = 0;
  for (let index = 0; index < head.length; index += 1) {
    const byte = head[index];
    if (byte === 0x7b || byte === 0x5b) depth += 1;
    else if (byte === 0x7d || byte === 0x5d) depth -= 1;
    else if (byte === QUOTE) {
      const end = endOfString(head, index);
      if (depth === 1 && end - index === 4 && head.toString('latin1', index, end) === '"id"') {
        const match = ID_VALUE_AT_START.exec(head.toString('utf8', end, end + 256));
        if (match) return parseId(match[1]);
      }
      index = end - 1;
    }
  }
  const match = ID_AT_END.exec(tail.toString('utf8'));
  return match ? parseId(match[1]) : null;
}

/** The first `count` bytes of buffers that follow one another. */
function firstBytes(buffers: readonly Buffer[], count: number): Buffer {
  const kept: Buffer[] = [];
  let size = 0;
  for (const buffer of buffers) {
    if (size >= count) break;
    kept.push(buffer.subarray(0, count - size));
    size += kept[kept.length - 1].length;
  }
  return Buffer.concat(kept);
}

/** The last `count` bytes of buffers that follow one another. */
function lastBytes(buffers: readonly Buffer[], count: number): Buffer {
  const kept: Buffer[] = [];
  let size = 0;
  for (let index = buffers.length - 1; index >= 0 && size < count; index -= 1) {
    const buffer = buffers[index];
    kept.unshift(buffer.subarray(Math.max(0, buffer.length - (count - size))));
    size += kept[0].length;
  }
  return Buffer.concat(kept);
}

/**
 * Stands between standard input and the MCP transport. Requests arrive as lines of JSON; a
 * line passes through whole when it is at most `maxBytes` long and passes `scanRequest`.
 * Any other line is dropped without being kept in memory and reported to `refuse`, so the
 * client gets an answer and the transport never sees input that would make it close.
 *
 * With an `output` gate the guard also keeps the server from answering faster than the client
 * reads. Requests are handed over one at a time: after each, the server gets a turn of the
 * event loop to answer (every tool of this server answers within that turn), and while more
 * than `maxPendingOutput` bytes of answers wait to be read, no further request is read. The
 * stream stops taking input meanwhile, so standard input fills up and the client blocks.
 */
export class RequestGuard extends Transform {
  private parts: Buffer[] = [];
  private size = 0;
  private oversized = false;
  private head: Buffer = Buffer.alloc(0);
  private tail: Buffer = Buffer.alloc(0);

  constructor(
    private readonly maxBytes: number,
    private readonly refuse: (refusal: Refusal) => void,
    private readonly output?: OutputGate,
    private readonly maxPendingOutput = MAX_PENDING_OUTPUT_BYTES,
  ) {
    super();
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
    let start = 0;
    const next = (): void => {
      while (start < chunk.length) {
        const newline = chunk.indexOf(0x0a, start);
        const end = newline === -1 ? chunk.length : newline;
        if (end > start) this.accept(chunk.subarray(start, end));
        if (newline === -1) break;
        const answered = this.finishLine();
        start = newline + 1;
        if (answered && this.output) {
          // The answer is written in a later turn: look at the output after it, not now.
          setImmediate(this.whenOutputFits, next);
          return;
        }
      }
      done();
    };
    next();
  }

  /** Runs `next` now, or once the client has read the answers that are waiting. */
  private readonly whenOutputFits = (next: () => void): void => {
    const output = this.output as OutputGate;
    if (output.pending() > this.maxPendingOutput) output.whenDrained(next);
    else next();
  };

  /** Input that ends without a newline is not a request. */
  override _flush(done: TransformCallback): void {
    this.reset();
    done();
  }

  private accept(piece: Buffer): void {
    if (!this.oversized && this.size + piece.length <= this.maxBytes) {
      this.parts.push(piece);
    } else if (this.oversized) {
      this.tail = lastBytes([this.tail, piece], EDGE);
    } else {
      this.oversized = true;
      this.head = firstBytes([...this.parts, piece], EDGE);
      this.tail = lastBytes([...this.parts.slice(-2), piece], EDGE);
      this.parts = [];
    }
    this.size += piece.length;
  }

  /** Ends the line read so far. True when it was a request: handed over, or refused. */
  private finishLine(): boolean {
    const answered = this.oversized || this.size > 0;
    if (this.oversized) {
      this.refuse({ id: requestId(this.head, this.tail), reason: 'too-large' });
    } else if (this.size > 0) {
      const line = Buffer.concat([...this.parts, NEWLINE], this.size + 1);
      const text = line.subarray(0, this.size);
      const reason = scanRequest(text);
      if (reason) {
        this.refuse({ id: requestId(text.subarray(0, EDGE), text.subarray(-EDGE)), reason });
      } else this.push(line);
    }
    this.reset();
    return answered;
  }

  private reset(): void {
    this.parts = [];
    this.size = 0;
    this.oversized = false;
    this.head = Buffer.alloc(0);
    this.tail = Buffer.alloc(0);
  }
}
