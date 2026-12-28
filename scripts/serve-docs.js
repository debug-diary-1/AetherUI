#!/usr/bin/env node

// Serves the built docs site (packages/docs/dist) under its base path, for the
// end-to-end flows of the docs. A plain static server: it stays in the foreground
// until it is stopped.
//
// Usage: serve-docs.js [port] [base]   (defaults: 4321 and /docs/)

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const port = Number(process.argv[2] ?? 4321);
const base = `/${(process.argv[3] ?? '/docs/').replace(/^\/+|\/+$/g, '')}/`.replace('//', '/');
const root = path.join(__dirname, '..', 'packages', 'docs', 'dist');

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
};

if (!Number.isInteger(port) || port <= 0) {
  console.error('Usage: serve-docs.js [port] [base]');
  process.exit(2);
}
if (!fs.existsSync(path.join(root, 'index.html'))) {
  console.error(`serve-docs: ${root} has no index.html. Build the docs first (pnpm build).`);
  process.exit(1);
}

const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const send = (status, body, type = 'text/plain; charset=utf-8') => {
    response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(body);
  };
  if (pathname === base.slice(0, -1)) {
    response.writeHead(301, { Location: base });
    return response.end();
  }
  if (!pathname.startsWith(base)) return send(404, 'Not found');
  let file = path.join(root, pathname.slice(base.length));
  // Nothing outside the built site is served.
  if (file !== root && !file.startsWith(root + path.sep)) return send(404, 'Not found');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return send(404, 'Not found');
  send(200, fs.readFileSync(file), TYPES[path.extname(file)] ?? 'application/octet-stream');
});

server.listen(port, '127.0.0.1', () => {
  console.log(`serve-docs: http://127.0.0.1:${port}${base}`);
});
