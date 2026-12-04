// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:http';
import { isMain } from './is-main.mjs';
import { realpathSync, statSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthHandler } from './egov-auth.mjs';
import { screenPreview } from '../tools/xfdl/preview-route.mjs';
import { boardQuery, readBoardJson } from '../examples/egovframe/dist/board-contract.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const contentPolicy = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ";
// The v24 WRE bootstrap uses inline startup and dynamic script evaluation in the installed SDK.
const wrePolicy = "default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// Assets generated for the StempeedProbe desktop Chrome project by Nexacro SDK 24.0.0.600.
const wreAssets = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['_resource_/_theme_/host/theme_desktop_chrome.css', 'text/css; charset=utf-8'],
  ['nexacrolib/resources/images/waitimage.gif', 'image/gif'],
  ...['environment.xml.js', 'StempeedProbe.xadl.js', 'Base/Host.xfdl.js', '_resource_/_theme_/host/theme.desktop.map.js',
    'nexacrolib/framework/Framework.js', 'nexacrolib/component/CompBase.js', 'nexacrolib/component/ComComp.js']
    .map(file => [file, 'text/javascript; charset=utf-8']),
]);
const routes = new Map([
  ['/', ['examples/egovframe/index.html', 'text/html; charset=utf-8']],
  ['/board-list', ['examples/egovframe/board-list.html', 'text/html; charset=utf-8']],
  ['/board-work', ['examples/egovframe/board-list.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['examples/egovframe/styles.css', 'text/css; charset=utf-8']],
  ['/theme.css', ['examples/egovframe/theme.css', 'text/css; charset=utf-8']],
  ['/assignments.css', ['examples/egovframe/assignments.css', 'text/css; charset=utf-8']],
  ['/assignments-files.css', ['examples/egovframe/assignments-files.css', 'text/css; charset=utf-8']],
  ...['main', 'board-contract', 'board-client', 'board-view', 'auth-client', 'auth-view', 'editor-client', 'editor-view',
    'work-tabs', 'assignments-client', 'assignments-view', 'assignments-grid', 'grid-controls', 'board-grid', 'form-input',
    'assignments-files', 'assignments-workbook', 'xlsx-package',
    'theme'].map(name => [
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
export function createEgovDevServer({ backend, nexacroHostOrigin, nexacroWreDir, previewScreen, timeoutMs = 8000, auth = false, editor = false, authOptions = {}, authTests = false, sso, assistantAudit } = {}) {
  const origin = backendOrigin(backend);
  const preview = previewScreen === undefined ? undefined : screenPreview(previewScreen);
  const frameHost = backendOrigin(nexacroHostOrigin);
  const wre = nexacroWreDir === undefined ? undefined : realpathSync.native(nexacroWreDir);
  if (wre && !statSync(wre).isDirectory()) throw new TypeError('Nexacro WRE output must be a directory');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new RangeError('Invalid proxy timeout');
  const editing = Boolean(auth && editor && origin);
  const authentication = auth ? createAuthHandler({ ...authOptions, backend: origin, timeoutMs, editor: editing, sso, assistantAudit }) : undefined;
  const optional = new Map();
  if (auth && origin && sso) {
    for (const path of ['/sso/', '/sso/return']) optional.set(path, ['integrations/sso/login.html', 'text/html; charset=utf-8']);
  }
  if (editing && assistantAudit) optional.set('/assistant/', ['integrations/assistant/approve.html', 'text/html; charset=utf-8']);
  if (optional.size) optional.set('/integration-actions.js', ['integrations/sso/browser-actions.js', 'text/javascript; charset=utf-8']);
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', contentPolicy + "'none'");
    const address = server.address();
    const host = `127.0.0.1:${address?.port}`;
    const local = `http://${host}`;
    const ssoLanding = optional.has('/sso/return') && request.method === 'GET' && request.url?.split('?')[0] === '/sso/return';
    if (request.headers.host !== host || (request.headers.origin && request.headers.origin !== local) ||
        (request.headers['sec-fetch-site'] === 'cross-site' && !ssoLanding)) {
      reply(response, 403, 'origin_rejected'); return;
    }
    let url;
    try {
      if (!request.url?.startsWith('/') || request.url.startsWith('//')) throw new TypeError('Invalid request target');
      url = new URL(request.url, local);
    } catch { reply(response, 400, 'invalid_request'); return; }
    if (preview && url.pathname.startsWith('/preview/')) {
      await preview(request, response, url); return;
    }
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
    if (authentication && optional.has('/assistant/') && url.pathname === '/api/assistant/redeem' && !url.search) {
      await authentication.redeem(request, response); return;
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
          method: 'GET', headers: { Accept: 'application/json', 'X-Stempeed-Board-Text': 'exact' }, redirect: 'error',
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
    if (wre && url.pathname.startsWith('/nexacro/')) {
      const asset = url.pathname.slice('/nexacro/'.length) || 'index.html';
      const type = wreAssets.get(asset);
      if (!type) { reply(response, 404, 'not_found'); return; }
      try {
        const file = await realpath(resolve(wre, asset));
        const fromRoot = relative(wre, file);
        if (!fromRoot || isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith('..' + sep)) {
          reply(response, 404, 'not_found'); return;
        }
        const content = await readFile(file);
        if (asset === 'index.html') response.setHeader('Content-Security-Policy', wrePolicy);
        response.writeHead(200, { 'Content-Type': type });
        response.end(request.method === 'HEAD' ? undefined : content);
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') reply(response, 404, 'not_found');
        else reply(response, 503, 'wre_unavailable');
      }
      return;
    }
    const route = optional.get(url.pathname) ?? routes.get(url.pathname);
    const boardWork = url.pathname === '/board-work';
    if (!route || (boardWork && !(wre && editing))) { reply(response, 404, 'not_found'); return; }
    try {
      const content = await readFile(resolve(root, route[0]));
      let body = content;
      if (boardWork || url.pathname === '/') {
        const articleEditor = await readFile(resolve(root, 'examples/egovframe/article-editor.html'), 'utf8');
        body = content.toString('utf8').replace('<!-- article-editor -->', () => articleEditor);
        const actions = [];
        if (!boardWork && optional.has('/sso/')) actions.push('<a href="/sso/">기관 SSO 로그인</a>');
        if (optional.has('/assistant/')) actions.push('<a href="/assistant/" target="_blank" rel="noopener">도구의 배정표 조회 승인</a>');
        if (actions.length) body = body.replace('<!-- work-menu -->', () => '<nav aria-label="연동">' + actions.join(' · ') + '</nav><!-- work-menu -->');
        if (editing) {
          const main = boardWork ? '<main data-host-session="true" data-article-editor="enabled" ' : '<main data-article-editor="enabled" ';
          const [menu, assignments] = await Promise.all(['work-menu', 'assignments'].map(name =>
            readFile(resolve(root, `examples/egovframe/${name}.html`), 'utf8')));
          body = body.replace('<main ', main)
            .replace('<!-- work-menu -->', () => menu)
            .replace('<!-- assignments-panel -->', () =>
              `<div id="assignments-panel" data-work-panel="assignments" hidden>${assignments}</div>`)
            .replace('</head>', '<link rel="stylesheet" href="/assignments.css"><link rel="stylesheet" href="/assignments-files.css"></head>');
        }
      }
      if (boardWork) response.setHeader('Content-Security-Policy', contentPolicy + "'self'");
      else if (url.pathname === '/board-list' && (frameHost || wre)) {
        response.setHeader('Content-Security-Policy', contentPolicy + (frameHost ?? "'self'"));
      }
      response.writeHead(200, { 'Content-Type': route[1] });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch { reply(response, 503, 'build_required'); }
  });
  server.requestTimeout = 15000;
  server.on('close', () => authentication?.close());
  return server;
}
if (isMain(import.meta)) {
  const port = Number(process.env.PORT ?? 4174);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new RangeError('PORT must be 1024..65535');
  const server = createEgovDevServer({
    backend: process.env.STEMPEED_EGOV_BACKEND,
    nexacroHostOrigin: process.env.STEMPEED_NEXACRO_HOST_ORIGIN,
    nexacroWreDir: process.env.STEMPEED_NEXACRO_WRE_DIR,
    auth: process.env.STEMPEED_EGOV_AUTH === '1',
    editor: process.env.STEMPEED_EGOV_EDITOR === '1',
    assistantAudit: process.env.STEMPEED_ASSISTANT_AUDIT,
    sso: process.env.STEMPEED_SSO_ISSUER ? {
      issuer: process.env.STEMPEED_SSO_ISSUER, authorize: process.env.STEMPEED_SSO_AUTHORIZE,
      token: process.env.STEMPEED_SSO_TOKEN, clientId: process.env.STEMPEED_SSO_CLIENT_ID,
    } : undefined,
  });
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`Stempeed eGovFrame example: http://127.0.0.1:${port}`));
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
}
