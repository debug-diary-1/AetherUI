import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const MIB = 1024 * 1024;

/** Runs the server the way a client does: a child process, JSON lines over real pipes. */
function startServer(t, env = {}) {
  const child = spawn(process.execPath, [cli], {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  // A failed assertion must not leave the server running.
  t.after(() => child.kill('SIGKILL'));
  child.stdin.on('error', () => {});
  const waiting = new Map();
  const unmatched = [];
  let buffered = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffered += chunk;
    for (let end = buffered.indexOf('\n'); end !== -1; end = buffered.indexOf('\n')) {
      const message = JSON.parse(buffered.slice(0, end));
      buffered = buffered.slice(end + 1);
      const resolve = waiting.get(message.id);
      if (resolve) {
        waiting.delete(message.id);
        resolve(message);
      } else unmatched.push(message);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const exited = once(child, 'exit').then(([code, signal]) => ({ code, signal }));
  exited.then(() => {
    for (const resolve of waiting.values()) resolve({ exited: true });
  });

  const answer = (id, milliseconds = 60_000) =>
    new Promise((resolve, reject) => {
      const found = unmatched.findIndex((message) => message.id === id);
      if (found !== -1) return resolve(unmatched.splice(found, 1)[0]);
      const timer = setTimeout(
        () => reject(new Error(`No answer to request ${id} within ${milliseconds} ms`)),
        milliseconds,
      );
      waiting.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
    });
  const write = (text) =>
    new Promise((resolve, reject) =>
      child.stdin.write(text, (error) => (error ? reject(error) : resolve())),
    );
  const request = async (id, method, params) => {
    await write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    return answer(id);
  };
  const initialize = async () => {
    const reply = await request(0, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'aetherui-stdio-test', version: '1.0.0' },
    });
    assert.equal(reply.result.serverInfo.name, 'aetherui');
    await write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  };
  const validate = (id, document) =>
    request(id, 'tools/call', { name: 'validate_agent_ui', arguments: { document } });
  const end = async () => {
    child.stdin.end();
    return exited;
  };
  return {
    child,
    write,
    request,
    answer,
    initialize,
    validate,
    end,
    exited,
    stderr: () => stderr,
    unmatched,
  };
}

const smallGrid = {
  version: '1',
  root: { component: 'ae-grid', props: { columns: [{ id: 'a' }], data: [{ a: 1 }] } },
};
/** A valid grid of `rows` rows with 20 cells of `length` characters each. */
function largeGrid(rows, length) {
  const columns = Array.from({ length: 20 }, (_, index) => ({ id: `c${index}` }));
  const cell = 'x'.repeat(length);
  const row = Object.fromEntries(columns.map(({ id }) => [id, cell]));
  return {
    version: '1',
    root: {
      component: 'ae-grid',
      props: { columns, data: Array.from({ length: rows }, () => row) },
    },
  };
}

test('answers a valid document of 5,000 rows and 100,000 cells of 100 characters', async (t) => {
  const server = startServer(t);
  await server.initialize();
  const document = largeGrid(5000, 100);
  assert.ok(JSON.stringify(document).length > 10 * MIB);

  const reply = await server.validate(1, document);
  assert.deepEqual(reply.result.structuredContent, { ok: true, nodeCount: 1 });
  // The server is still there afterwards.
  const next = await server.validate(2, smallGrid);
  assert.deepEqual(next.result.structuredContent, { ok: true, nodeCount: 1 });

  assert.deepEqual(await server.end(), { code: 0, signal: null });
});

test('answers a request over the size limit with an error and keeps serving', async (t) => {
  const server = startServer(t);
  await server.initialize();
  // Twice the default limit, written in pieces the way a pipe delivers it.
  const document = largeGrid(5000, 700);
  const line = `${JSON.stringify({
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: { name: 'validate_agent_ui', arguments: { document } },
  })}\n`;
  assert.ok(line.length > 64 * MIB);
  await server.write(line);

  const reply = await server.answer(7);
  assert.equal(reply.result, undefined);
  assert.equal(reply.error.code, -32600);
  assert.match(reply.error.message, /larger than 32 MiB/);
  assert.deepEqual(reply.error.data, { reason: 'too-large', maxBytes: 32 * MIB });

  const next = await server.validate(8, smallGrid);
  assert.deepEqual(next.result.structuredContent, { ok: true, nodeCount: 1 });
  const component = await server.request(9, 'tools/call', {
    name: 'get_component',
    arguments: { tagName: 'ae-grid' },
  });
  assert.equal(component.result.structuredContent.component.tagName, 'ae-grid');

  assert.deepEqual(await server.end(), { code: 0, signal: null });
  assert.match(server.stderr(), /larger than 32 MiB/);
});

test('finds the request id wherever the client put it, and answers null without one', async (t) => {
  const server = startServer(t, { AETHERUI_MCP_MAX_REQUEST_BYTES: String(MIB) });
  await server.initialize();
  const padding = 'x'.repeat(2 * MIB);

  // The id after the parameters, as some clients write it.
  await server.write(
    `{"jsonrpc":"2.0","method":"tools/call","params":{"p":"${padding}"},"id":"late"}\n`,
  );
  const late = await server.answer('late');
  assert.deepEqual(late.error.data, { reason: 'too-large', maxBytes: MIB });

  // An "id" inside the parameters is not the request id.
  await server.write(
    `{"jsonrpc":"2.0","method":"tools/call","params":{"id":41,"p":"${padding}","id":42},"id":43}\n`,
  );
  assert.equal((await server.answer(43)).error.code, -32600);

  // No id at all: the error cannot name the request.
  await server.write(`{"jsonrpc":"2.0","method":"notifications/x","params":{"p":"${padding}"}}\n`);
  const anonymous = await server.answer(null);
  assert.equal(anonymous.error.data.reason, 'too-large');

  // Exactly at the limit is accepted (and answered as the unknown method it is).
  const sized = (id, bytes) => {
    const head = `{"jsonrpc":"2.0","id":${id},"method":"x/unknown","params":{"p":"`;
    const tail = `"}}`;
    return `${head}${'y'.repeat(bytes - head.length - tail.length)}${tail}\n`;
  };
  await server.write(sized(50, MIB));
  assert.equal((await server.answer(50)).error.code, -32601);
  await server.write(sized(51, MIB + 1));
  assert.equal((await server.answer(51)).error.data.reason, 'too-large');

  const next = await server.validate(52, smallGrid);
  assert.deepEqual(next.result.structuredContent, { ok: true, nodeCount: 1 });
  assert.deepEqual(server.unmatched, []);
  assert.deepEqual(await server.end(), { code: 0, signal: null });
});

test('rejects a request with a huge object before parsing it, and answers the rest itself', async (t) => {
  const server = startServer(t);
  await server.initialize();

  // Over the validator's limits but not absurd: the tool answers, exactly as the library does.
  const props = Object.fromEntries(Array.from({ length: 1001 }, (_, index) => [`k${index}`, 1]));
  const tooManyKeys = await server.validate(10, {
    version: '1',
    root: { component: 'ae-button', props },
  });
  assert.deepEqual(tooManyKeys.result.structuredContent.issues, [
    {
      path: '$.root.props',
      code: 'limit-exceeded',
      message: 'Object must have at most 1000 keys.',
    },
  ]);
  let nested = 1;
  for (let level = 0; level < 300; level += 1) nested = [nested];
  const tooDeep = await server.validate(11, {
    version: '1',
    root: { component: 'ae-accordion', props: { value: nested } },
  });
  assert.deepEqual(
    tooDeep.result.structuredContent.issues.map((issue) => `${issue.code} ${issue.path}`),
    ['limit-exceeded $.root.props.value'],
  );

  const keys = Array.from({ length: 200_000 }, (_, index) => `"k${index}":1`).join(',');
  await server.write(
    `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"validate_agent_ui","arguments":{"document":{"version":"1","root":{"component":"ae-button","props":{${keys}}}}}}}\n`,
  );
  const wide = await server.answer(1);
  assert.equal(wide.error.code, -32600);
  assert.deepEqual(wide.error.data, { reason: 'too-many-keys', maxKeys: 100_000 });

  // Deep nesting is not refused unread: the tool answers it, as the library does.
  const depth = 100_000;
  await server.write(
    `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"validate_agent_ui","arguments":{"document":{"version":"1","root":{"component":"ae-accordion","props":{"value":${'['.repeat(depth)}${']'.repeat(depth)}}}}}}}\n`,
  );
  const deep = await server.answer(2);
  assert.deepEqual(
    deep.result.structuredContent.issues.map((issue) => `${issue.code} ${issue.path}`),
    ['limit-exceeded $.root.props.value'],
  );

  // Braces and commas inside strings are text, not structure.
  const text = '{"a":1,'.repeat(5000);
  const reply = await server.validate(3, {
    version: '1',
    root: { component: 'ae-accordion', props: { value: [text.slice(0, 20_000)] } },
  });
  assert.equal(reply.result.structuredContent.ok, true);

  assert.deepEqual(await server.end(), { code: 0, signal: null });
});

test('applies the limits on node text and object size through the validation tool', async (t) => {
  const server = startServer(t);
  await server.initialize();
  const issues = async (id, root) => {
    const reply = await server.validate(id, { version: '1', root });
    assert.equal(reply.result.isError, true);
    return reply.result.structuredContent.issues.map((issue) => `${issue.code} ${issue.path}`);
  };
  assert.deepEqual(await issues(1, { component: 'ae-button', id: 'x'.repeat(201) }), [
    'limit-exceeded $.root.id',
  ]);
  assert.deepEqual(await issues(2, { component: 'ae-button', children: ['x'.repeat(20_001)] }), [
    'limit-exceeded $.root.children[0]',
  ]);
  assert.deepEqual(
    await issues(3, {
      component: 'ae-button',
      props: Object.fromEntries(Array.from({ length: 1000 }, (_, index) => [`k${index}`, 1])),
    }),
    Array.from({ length: 100 }, (_, index) => `unknown-property $.root.props.k${index}`),
  );
  assert.deepEqual(
    await issues(4, {
      component: 'ae-grid',
      props: {
        columns: [{ id: 'ae-grid:select' }, { id: 'a' }],
        sort: [{ column: 'a', direction: 'asc' }],
        view: { columnWidths: { a: 120 }, sort: [{ column: 'a', direction: 'desc' }] },
      },
    }),
    ['reserved-id $.root.props.columns[0].id', 'conflicting-properties $.root.props.sort'],
  );
  assert.deepEqual(await server.end(), { code: 0, signal: null });
});

test('exits with a failure code when it stops before the client closed its input', async (t) => {
  const server = startServer(t);
  await server.initialize();
  // The client stops reading: the server cannot write its answers any more.
  server.child.stdout.destroy();
  for (let id = 1; id <= 3; id += 1) {
    await server
      .write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name: 'get_component', arguments: { tagName: 'ae-grid' } },
        })}\n`,
      )
      .catch(() => {});
  }
  const { code } = await server.exited;
  assert.notEqual(code, 0);
  assert.match(server.stderr(), /aetherui-mcp: /);
});

test('rejects a size limit it cannot use', async (t) => {
  for (const value of ['0', '-5', 'lots', '1e99', String(1024 * MIB)]) {
    const server = startServer(t, { AETHERUI_MCP_MAX_REQUEST_BYTES: value });
    const { code } = await server.exited;
    assert.equal(code, 1, value);
    assert.match(server.stderr(), /AETHERUI_MCP_MAX_REQUEST_BYTES/, value);
  }
});

test('stops reading requests while the client leaves the answers unread', async (t) => {
  const { readFile } = await import('node:fs/promises');
  const child = spawn(process.execPath, [cli], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  child.stdin.on('error', () => {});
  child.stderr.resume();
  // The client does not read: answers stay in the server until it does.
  child.stdout.pause();

  child.stdin.write(
    '{"jsonrpc":"2.0","id":"init","method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}\n',
  );
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');

  // Each answer is the grid contract, several hundred kilobytes. Each request is padded to
  // 16 KiB so that the pipes between the two processes hold only a few of them.
  const total = 400;
  const request = (id) =>
    `${`{"jsonrpc":"2.0","id":${id},"method":"tools/call","params":{"name":"get_component","arguments":{"tagName":"ae-grid"}}}`.padEnd(16 * 1024 - 1)}\n`;
  let sent = 0;
  const pump = () => {
    while (sent < total) {
      sent += 1;
      if (!child.stdin.write(request(sent))) return;
    }
    child.stdin.off('drain', pump);
    child.stdin.end();
  };
  child.stdin.on('drain', pump);
  pump();

  // Wait until the client can no longer write: the count of requests sent stops growing.
  const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  let stable = 0;
  for (let last = -1; stable < 10; await pause(100)) {
    stable = sent === last ? stable + 1 : 0;
    last = sent;
  }
  // The server took what fits in 16 MiB of answers and what the pipes hold, not all 400:
  // answering everything would keep some 200 MiB of answers in its memory.
  assert.ok(sent < 150, `the server kept reading: ${sent} of ${total} requests were taken`);
  if (process.platform === 'linux') {
    const status = await readFile(`/proc/${child.pid}/status`, 'utf8');
    const residentMiB = Number(/VmRSS:\s+(\d+)/.exec(status)[1]) / 1024;
    assert.ok(residentMiB < 300, `the server holds ${residentMiB.toFixed(0)} MiB`);
  }

  // Once the client reads, the server goes on: every request is answered, in order.
  const ids = [];
  let buffered = '';
  let largest = 0;
  child.stdout.setEncoding('utf8');
  child.stdout.resume();
  child.stdout.on('data', (chunk) => {
    buffered += chunk;
    for (let end = buffered.indexOf('\n'); end !== -1; end = buffered.indexOf('\n')) {
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 1);
      largest = Math.max(largest, line.length);
      const message = JSON.parse(line);
      if (typeof message.id === 'number') {
        assert.equal(message.result.structuredContent.component.tagName, 'ae-grid');
        ids.push(message.id);
      }
    }
  });
  const [code, signal] = await once(child, 'exit');
  assert.deepEqual({ code, signal }, { code: 0, signal: null });
  assert.deepEqual(
    ids,
    Array.from({ length: total }, (_, index) => index + 1),
  );
  assert.ok(largest > 100 * 1024, `an answer is ${largest} characters`);
});
