// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthHandler } from './egov-auth.mjs';
import { boardQuery, readBoardJson } from '../examples/egovframe/dist/board-contract.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const contentPolicy = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ";
const routes = new Map([
  ['/', ['examples/egovframe/index.html', 'text/html; charset=utf-8']],
  ['/board-list', ['examples/egovframe/board-list.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['examples/egovframe/styles.css', 'text/css; charset=utf-8']],
  ...['main', 'board-contract', 'board-client', 'auth-client', 'auth-view', 'editor-client', 'editor-view'].map(name => [
    `/examples/egovframe/dist/${name}.js`, [`examples/egovframe/dist/${name}.js`, 'text/javascript; charset=utf-8'],
  ]),
  ...['index', 'schema'].map(name => [
    `/packages/data/dist/${name}.js`, [`packages/data/dist/${name}.js`, 'text/javascript; charset=utf-8'],
  ]),
  ['/packages/core/dist/index.js', ['packages/core/dist/index.js', 'text/javascript; charset=utf-8']],
]);

export function backendOrigin(value) {
  if (value === undefined) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
      Number(url.port) < 1024 || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new TypeError('Use an explicit http://127.0.0.1:PORT development origin');
  }
  return url.origin;
}
function searchQuery(params) {
  const allowed = new Set(['bbsId', 'pageIndex', 'searchCnd', 'searchWrd']);
  for (const key of params.keys()) {
    if (!allowed.has(key) || params.getAll(key).length !== 1) throw new TypeError('Unsupported query');
  }
  const page = params.get('pageIndex');
  if (page === null || !/^[1-9]\d*$/.test(page) || (params.has('searchCnd') && params.get('searchCnd') !== '0')) {
    throw new TypeError('Unsupported query');
  }
  return boardQuery({ bbsId: params.get('bbsId'), pageIndex: Number(page), searchWrd: params.get('searchWrd') ?? '' });
}
function reply(response, status, error) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify({ error }));
}

/** Loopback development bridge for public board reads and explicitly enabled authenticated routes. */
export function createEgovDevServer({ backend, nexacroHostOrigin, timeoutMs = 8000, auth = false, editor = false, authOptions = {}, authTests = false } = {}) {
  const origin = backendOrigin(backend);
  const frameHost = backendOrigin(nexacroHostOrigin);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new RangeError('Invalid proxy timeout');
  const editing = Boolean(auth && editor && origin);
  const authentication = auth ? createAuthHandler({ ...authOptions, backend: origin, timeoutMs, editor: editing }) : undefined;
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', contentPolicy + "'none'");
    const address = server.address();
    const host = `127.0.0.1:${address?.port}`;
    const local = `http://${host}`;
    if (request.headers.host !== host || (request.headers.origin && request.headers.origin !== local) ||
        request.headers['sec-fetch-site'] === 'cross-site') {
      reply(response, 403, 'origin_rejected'); return;
    }
    let url;
    try {
      if (!request.url?.startsWith('/') || request.url.startsWith('//')) throw new TypeError('Invalid request target');
      url = new URL(request.url, local);
    } catch { reply(response, 400, 'invalid_request'); return; }
    if (authentication && authTests && request.method === 'GET' && ['/tests/auth-live.html', '/tests/auth-live.mjs'].includes(url.pathname)) {
      try {
        const html = url.pathname.endsWith('.html');
        const file = html ? 'examples/egovframe/index.html' : 'tests/browser/auth-live.mjs';
        let content = await readFile(resolve(root, file), 'utf8');
        if (html) content = content.replace('/examples/egovframe/dist/main.js', '/tests/auth-live.mjs');
        response.writeHead(200, { 'Content-Type': html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' });
        response.end(content);
      } catch { reply(response, 503, 'build_required'); }
      return;
    }
    if (authentication && url.pathname.startsWith('/api/egov/auth/')) {
      await authentication.handle(request, response, url, local); return;
    }
    if (url.pathname === '/api/egov/board') {
      if (request.method !== 'GET') { response.setHeader('Allow', 'GET'); reply(response, 405, 'read_only'); return; }
      let query;
      try { query = searchQuery(url.searchParams); }
      catch { reply(response, 400, 'invalid_query'); return; }
      if (!origin) { reply(response, 503, 'backend_not_configured'); return; }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const disconnect = () => { if (!response.writableEnded) controller.abort(); };
      response.once('close', disconnect);
      try {
        const upstream = await fetch(`${origin}/board?${query}`, {
          method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error',
          signal: controller.signal, credentials: 'omit', cache: 'no-store',
        });
        // Do not forward client Cookie/Authorization, upstream cookies, CORS or Location.
        if (!upstream.ok) {
          await upstream.body?.cancel();
          reply(response, upstream.status, 'upstream_http_error'); return;
        }
        const data = await readBoardJson(upstream);
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(data));
      } catch {
        if (!response.destroyed) reply(response, controller.signal.aborted ? 504 : 502, 'backend_unavailable');
      } finally {
        clearTimeout(timer);
        response.removeListener('close', disconnect);
      }
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD'); reply(response, 405, 'read_only'); return;
    }
    const route = routes.get(url.pathname);
    if (!route) { reply(response, 404, 'not_found'); return; }
    try {
      const content = await readFile(resolve(root, route[0]));
      if (frameHost && url.pathname === '/board-list') {
        response.setHeader('Content-Security-Policy', contentPolicy + frameHost);
      }
      response.writeHead(200, { 'Content-Type': route[1] });
      const body = editing && url.pathname === '/'
        ? content.toString('utf8').replace('<main ', '<main data-article-editor="enabled" ')
        : content;
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch { reply(response, 503, 'build_required'); }
  });
  server.requestTimeout = 15000;
  server.on('close', () => authentication?.close());
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4174);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new RangeError('PORT must be 1024..65535');
  const server = createEgovDevServer({
    backend: process.env.STEMPEED_EGOV_BACKEND,
    nexacroHostOrigin: process.env.STEMPEED_NEXACRO_HOST_ORIGIN,
    auth: process.env.STEMPEED_EGOV_AUTH === '1',
    editor: process.env.STEMPEED_EGOV_EDITOR === '1',
  });
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`Stempeed eGovFrame example: http://127.0.0.1:${port}`));
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
}
