// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as rawRequest } from 'node:http';
import { createEgovDevServer, backendOrigin } from '../scripts/serve-egovframe.mjs';
import { BoardClient } from '../examples/egovframe/dist/board-client.js';
import { boardQuery } from '../examples/egovframe/dist/board-contract.js';
import { envelope, search } from './fixtures/egovframe.mjs';

async function start(server, context) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  context.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}
const api = '/api/egov/board?' + boardQuery(search());
function json(response, data = envelope()) { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(data)); }
test('eGov example is unconfigured, not silently backed by fixture data', async context => {
  const base = await start(createEgovDevServer(), context);
  const res = await fetch(base + api); assert.equal(res.status, 503); assert.deepEqual(await res.json(), { error: 'backend_not_configured' });
});
test('backend origin must be an explicit loopback development origin', () => {
  assert.equal(backendOrigin('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080');
  assert.equal(backendOrigin(undefined), undefined);
  for (const value of ['https://127.0.0.1:8080', 'http://example.test:8080', 'http://localhost:8080', 'http://127.0.0.1', 'http://127.0.0.1:8080/board', 'http://u:p@127.0.0.1:8080', 'http://127.0.0.1:8080/?x=1']) {
    assert.throws(() => backendOrigin(value));
  }
});
test('Nexacro frame host requires one explicit loopback origin', () => {
  for (const value of ['*', 'http://127.0.0.1', 'https://127.0.0.1:4180', 'http://localhost:4180',
    'http://127.0.0.1:4180/host', 'http://127.0.0.1:4180/?mode=host']) {
    assert.throws(() => createEgovDevServer({ nexacroHostOrigin: value }), TypeError);
  }
});
test('only the public board-list document may be framed by the configured Nexacro origin', async context => {
  const host = 'http://127.0.0.1:4180';
  const standalone = await start(createEgovDevServer(), context);
  const base = await start(createEgovDevServer({ nexacroHostOrigin: host + '/', auth: true }), context);
  const original = await fetch(standalone + '/board-list?bbsId=PUBLIC');
  assert.equal(original.status, 200);
  const defaultPolicy = original.headers.get('content-security-policy');
  assert.match(defaultPolicy, /frame-ancestors 'none'$/);
  const expected = defaultPolicy.replace("frame-ancestors 'none'", 'frame-ancestors ' + host);
  for (const method of ['GET', 'HEAD']) {
    const page = await fetch(base + '/board-list?bbsId=PUBLIC', { method, headers: { 'Sec-Fetch-Site': 'same-site' } });
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.equal(page.headers.get('content-security-policy'), expected);
    assert.equal(page.headers.get('access-control-allow-origin'), null);
    if (method === 'HEAD') assert.equal(await page.text(), '');
    else assert.match(await page.text(), /<script\b[^>]*type="module"/);
  }
  for (const [path, options, status] of [
    ['/', {}, 200],
    ['/styles.css', {}, 200],
    ['/unknown', {}, 404],
    ['/board-list', { method: 'POST' }, 405],
    ['/board-list', { headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403],
    [api, { headers: { Origin: host } }, 403],
    ['/api/egov/auth/session', { headers: { Origin: host, 'X-Stempeed-Request': '1' } }, 403],
  ]) {
    const page = await fetch(base + path, options);
    assert.equal(page.status, status, path);
    assert.equal(page.headers.get('content-security-policy'), defaultPolicy, path);
  }
});
test('fixture HTTP integration reaches only GET /board and strips authentication headers', async context => {
  let seen;
  const upstream = await start(createServer((request, response) => { seen = request; json(response); }), context);
  const base = await start(createEgovDevServer({ backend: upstream }), context);
  const res = await fetch(base + api, { headers: { Cookie: 'fake=credential', Authorization: 'Bearer fake', 'X-Forwarded-Host': 'evil.test' } });
  assert.equal(res.status, 200); assert.equal(seen.method, 'GET'); assert.ok(seen.url.startsWith('/board?'));
  assert.equal(seen.headers.cookie, undefined); assert.equal(seen.headers.authorization, undefined); assert.equal(seen.headers['x-forwarded-host'], undefined);
  const client = new BoardClient((url, init) => fetch(new URL(url, base), init));
  assert.equal((await client.load(search())).status, 'ok'); assert.equal(client.dataset.size, 1);
});
test('proxy refuses writes, arbitrary paths, duplicate keys and backend URL injection', async context => {
  let calls = 0; const upstream = await start(createServer((request, response) => { calls++; json(response); }), context);
  const base = await start(createEgovDevServer({ backend: upstream }), context);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) assert.equal((await fetch(base + api, { method })).status, 405);
  for (const path of ['/api/egov/login', '/.env', '/.git/config', '/node_modules/typescript/package.json', '/packages/data/src/index.ts']) assert.equal((await fetch(base + path)).status, 404);
  for (const suffix of ['&url=https://example.test', '&bbsId=OTHER', '&__proto__=x', '&searchCnd=1']) assert.equal((await fetch(base + api + suffix)).status, 400);
  assert.equal((await fetch(base + '/api/egov/board?bbsId=X&pageIndex=0')).status, 400);
  assert.equal(calls, 0);
});
test('proxy enforces host and origin boundaries without enabling CORS', async context => {
  const base = await start(createEgovDevServer(), context);
  for (const headers of [{ Host: 'evil.test' }, { Origin: 'https://evil.test' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    const res = await new Promise((resolve, reject) => {
      const req = rawRequest(base + api, { headers }, response => { response.resume(); response.on('end', () => resolve(response)); });
      req.on('error', reject); req.end();
    });
    assert.equal(res.statusCode, 403); assert.equal(res.headers['access-control-allow-origin'], undefined);
  }
});
test('redirects cannot make the proxy contact a different endpoint', async context => {
  let redirected = false;
  const upstream = await start(createServer((request, response) => {
    if (request.url.startsWith('/board?')) { response.writeHead(302, { Location: '/admin' }); response.end(); }
    else { redirected = true; json(response); }
  }), context);
  const base = await start(createEgovDevServer({ backend: upstream }), context);
  assert.equal((await fetch(base + api)).status, 502); assert.equal(redirected, false);
});
test('upstream HTTP error and cookies are not reflected in response body or headers', async context => {
  const upstream = await start(createServer((request, response) => { response.writeHead(403, { 'Set-Cookie': 'fake=secret', Location: '/secret' }); response.end('PRIVATE ERROR CONTENT'); }), context);
  const base = await start(createEgovDevServer({ backend: upstream }), context);
  const res = await fetch(base + api); assert.equal(res.status, 403);
  assert.equal(res.headers.get('set-cookie'), null); assert.equal(res.headers.get('location'), null);
  assert.equal((await res.text()).includes('PRIVATE'), false);
});
test('unreachable, invalid-content and timed-out upstreams fail closed', async context => {
  const upstream = await start(createServer((request, response) => { response.end('<html>login</html>'); }), context);
  const base = await start(createEgovDevServer({ backend: upstream }), context);
  assert.equal((await fetch(base + api)).status, 502);
  const hanging = await start(createServer(() => {}), context);
  const timeout = await start(createEgovDevServer({ backend: hanging, timeoutMs: 30 }), context);
  assert.equal((await fetch(timeout + api)).status, 504);
});
test('eGov HTML and every runtime module are served with restrictive headers', async context => {
  const base = await start(createEgovDevServer(), context); const home = await fetch(base);
  const html = await home.text(); assert.match(html, /읽기 전용/); assert.match(html, /type="module"/);
  assert.match(home.headers.get('content-security-policy'), /connect-src 'self'/);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  const todo = [new URL('/examples/egovframe/dist/main.js', base).href]; const seen = new Set();
  while (todo.length) {
    const url = todo.pop(); if (seen.has(url)) continue; seen.add(url);
    const res = await fetch(url); assert.equal(res.status, 200, url); assert.match(res.headers.get('content-type'), /javascript/);
    for (const match of (await res.text()).matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)) {
      assert.ok(match[1].startsWith('.')); todo.push(new URL(match[1], url).href);
    }
  }
  assert.equal(seen.size, 10);
  assert.ok(seen.has(new URL('/examples/egovframe/dist/editor-client.js', base).href));
  assert.ok(seen.has(new URL('/examples/egovframe/dist/editor-view.js', base).href));
  assert.ok(seen.has(new URL('/examples/egovframe/dist/auth-client.js', base).href));
  assert.ok(seen.has(new URL('/examples/egovframe/dist/auth-view.js', base).href));
  assert.equal((await fetch(base + '/examples/egovframe/dist/main.js.map')).status, 404);
});
