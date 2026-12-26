#!/usr/bin/env node

import process from 'node:process';
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createAetherUiMcpServer } from './server.js';
import {
  formatBytes,
  MAX_REQUEST_OBJECT_KEYS,
  readMaxRequestBytes,
  RequestGuard,
} from './stdin-guard.js';
import type { OutputGate, Refusal } from './stdin-guard.js';

const log = (message: string): void => {
  process.stderr.write(`aetherui-mcp: ${message.slice(0, 500)}\n`);
};

let maxBytes: number;
try {
  maxBytes = readMaxRequestBytes(process.env.AETHERUI_MCP_MAX_REQUEST_BYTES);
} catch (error) {
  log((error as Error).message);
  process.exit(1);
}

/** JSON-RPC "Invalid Request": the request was not read, so no tool ran. */
const INVALID_REQUEST = -32600;
const refusals = {
  'too-large': {
    message: `Request is larger than ${formatBytes(maxBytes)} and was not read. Send less inline data, or have the host raise AETHERUI_MCP_MAX_REQUEST_BYTES.`,
    data: { reason: 'too-large', maxBytes },
  },
  'too-many-keys': {
    message: `Request has an object with more than ${MAX_REQUEST_OBJECT_KEYS} keys and was not read.`,
    data: { reason: 'too-many-keys', maxKeys: MAX_REQUEST_OBJECT_KEYS },
  },
} as const;

function refuse({ id, reason }: Refusal): void {
  const { message, data } = refusals[reason];
  log(message);
  process.stdout.write(
    `${JSON.stringify({ jsonrpc: '2.0', id, error: { code: INVALID_REQUEST, message, data } })}\n`,
  );
}

/**
 * Standard output as the guard sees it. Answers that the client has not read yet wait in this
 * process; the guard stops reading requests while too many of them do.
 */
const output: OutputGate = {
  pending: () => process.stdout.writableLength,
  whenDrained(callback) {
    const events = ['drain', 'close', 'error'] as const;
    const proceed = (): void => {
      for (const event of events) process.stdout.off(event, proceed);
      callback();
    };
    for (const event of events) process.stdout.on(event, proceed);
  },
};

let inputEnded = false;
let lastError: Error | undefined;
const guard = new RequestGuard(maxBytes, refuse, output);
process.stdin.once('end', () => {
  inputEnded = true;
});
process.stdin.once('error', (error) => {
  lastError = error;
  guard.end();
});
process.stdin.pipe(guard);

/** Tells whether the server stopped because the client was done, or because something broke. */
class GuardedTransport extends StdioServerTransport {
  override async close(): Promise<void> {
    await super.close();
    // Nothing reads requests any more: let go of standard input so the process ends.
    process.stdin.unpipe(guard);
    process.stdin.pause();
    if (inputEnded) return;
    log(`stopped before the client closed its input${lastError ? `: ${lastError.message}` : '.'}`);
    process.exitCode = 1;
  }
}

serveStdio(createAetherUiMcpServer, {
  // The guard hands over one whole line at a time, so the transport never holds more.
  transport: new GuardedTransport(guard, process.stdout, { maxBufferSize: maxBytes + 1024 }),
  onerror(error) {
    lastError = error;
    log(error.message);
  },
});
