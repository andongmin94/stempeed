// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { egovBackend, proxyBoard } from './egov-proxy.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const routes = new Map([
  ['/tests/egovframe.html', ['tests/browser/egovframe.html', 'text/html; charset=utf-8']],
  ['/tests/egovframe-live.html', ['tests/browser/egovframe-live.html', 'text/html; charset=utf-8']],
  ['/tests/browser/egovframe-entry.mjs', ['tests/browser/egovframe-entry.mjs', 'text/javascript; charset=utf-8']],
  ['/tests/browser/egovframe.mjs', ['tests/browser/egovframe.mjs', 'text/javascript; charset=utf-8']],
  ['/tests/browser/egovframe-live.mjs', ['tests/browser/egovframe-live.mjs', 'text/javascript; charset=utf-8']],
  ['/tests/fixtures/egovframe.mjs', ['tests/fixtures/egovframe.mjs', 'text/javascript; charset=utf-8']],

  ['/egovframe/', ['examples/egovframe/index.html', 'text/html; charset=utf-8']],
  ['/egovframe/styles.css', ['examples/egovframe/styles.css', 'text/css; charset=utf-8']],
  ['/examples/egovframe/dist/main.js', ['examples/egovframe/dist/main.js', 'text/javascript; charset=utf-8']],
  ['/examples/egovframe/dist/page.js', ['examples/egovframe/dist/page.js', 'text/javascript; charset=utf-8']],
  ['/examples/egovframe/dist/board.js', ['examples/egovframe/dist/board.js', 'text/javascript; charset=utf-8']],
  ['/tests/workbench.html', ['tests/browser/workbench.html', 'text/html; charset=utf-8']],
  ['/tests/browser/entry.mjs', ['tests/browser/entry.mjs', 'text/javascript; charset=utf-8']],
  ['/tests/browser/workbench.mjs', ['tests/browser/workbench.mjs', 'text/javascript; charset=utf-8']],
  ['/', ['examples/workbench/index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['examples/workbench/styles.css', 'text/css; charset=utf-8']],
  ['/examples/workbench/dist/main.js', ['examples/workbench/dist/main.js', 'text/javascript; charset=utf-8']],
  ['/examples/workbench/dist/workbench.js', ['examples/workbench/dist/workbench.js', 'text/javascript; charset=utf-8']],
  ['/examples/workbench/dist/members.js', ['examples/workbench/dist/members.js', 'text/javascript; charset=utf-8']],
  ['/examples/workbench/dist/text-draft.js', ['examples/workbench/dist/text-draft.js', 'text/javascript; charset=utf-8']],
  ['/packages/core/dist/index.js', ['packages/core/dist/index.js', 'text/javascript; charset=utf-8']],
  ['/packages/data/dist/index.js', ['packages/data/dist/index.js', 'text/javascript; charset=utf-8']],
  ['/packages/data/dist/schema.js', ['packages/data/dist/schema.js', 'text/javascript; charset=utf-8']],
]);

/** Loopback-only development server. Not a production server or Nexacro host. */
export function createDevServer(options = {}) {
  const backend = egovBackend(options.egovBackend);
  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    let parsed;
    try { parsed = new URL(request.url ?? '/', 'http://localhost'); }
    catch { response.writeHead(400); response.end(); return; }
    if (parsed.pathname === '/api/egov/board') {
      await proxyBoard(request, response, parsed.searchParams, backend); return;
    }
    if (parsed.pathname === '/egovframe/' || parsed.pathname === '/tests/egovframe.html' || parsed.pathname === '/tests/egovframe-live.html') {
      response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }); response.end(); return;
    }
    let route;
    try { route = routes.get(parsed.pathname); }
    catch { response.writeHead(400); response.end(); return; }
    if (!route) { response.writeHead(404); response.end('Not found'); return; }
    try {
      const content = await readFile(resolve(root, route[0]));
      response.writeHead(200, { 'Content-Type': route[1] });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch {
      response.writeHead(503); response.end('Build the workbench with npm run build first.');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new RangeError('PORT must be 1024..65535');
  const server = createDevServer({ egovBackend: process.env.EGOV_BACKEND_URL });
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`Stempeed Workbench: http://127.0.0.1:${port}`));
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
}
