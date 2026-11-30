// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import { createDevServer } from '../scripts/serve.mjs';
import { egovBackend } from '../scripts/egov-proxy.mjs';
import { boardResponse, search } from './fixtures/egovframe.mjs';
import { boardPath, BoardQuery } from '../examples/egovframe/dist/board.js';
async function listen(context, server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  context.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}
const path = boardPath(search);
for (const value of ['https://127.0.0.1:8080', 'http://example.com:8080', 'http://127.0.0.1:8080/private', 'http://user:pass@127.0.0.1:8080', 'http://127.0.0.1:8080/?x=1', 'http://127.0.0.1:8080/#x']) {
  test(`proxy config rejects ${value}`, () => assert.throws(() => egovBackend(value), TypeError));
}
test('unset backend explicitly returns 503; no automatic fixture fallback', async context => {
  const base = await listen(context, createDevServer()); const res = await fetch(base + path);
  assert.equal(res.status, 503); assert.deepEqual(await res.json(), { error: 'backend_not_configured' });
});
test('read-only proxy completes a real HTTP chain against a labeled fixture server', async context => {
  let calls = 0;
  const upstream = await listen(context, createServer((req, res) => {
    calls++; const url = new URL(req.url, 'http://local');
    assert.equal(req.method, 'GET'); assert.equal(url.pathname, '/board'); assert.equal(url.searchParams.get('bbsId'), search.boardId);
    for (const h of ['cookie', 'authorization', 'origin', 'x-forwarded-for']) assert.equal(req.headers[h], undefined);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'PRIVATE=fake', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(boardResponse()));
  }));
  const base = await listen(context, createDevServer({ egovBackend: upstream }));
  const raw = await fetch(base + path, { headers: { Cookie: 'secret=fake', Authorization: 'Bearer fake', 'X-Forwarded-For': 'fake' } });
  assert.equal(raw.status, 200); assert.equal(raw.headers.get('set-cookie'), null); assert.equal(raw.headers.get('access-control-allow-origin'), null);
  assert.equal(raw.headers.get('cache-control'), 'no-store');
  const query = new BoardQuery((path, init) => fetch(base + path, init));
  assert.equal((await query.load(search)).kind, 'loaded'); assert.equal(query.dataset.size, 1); assert.equal(calls, 2); query.dispose();
});
test('proxy rejects writes, foreign origins, host rebinding and arbitrary endpoints before forwarding', async context => {
  let calls = 0; const upstream = await listen(context, createServer((_, res) => { calls++; res.end('{}'); }));
  const base = await listen(context, createDevServer({ egovBackend: upstream }));
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) assert.equal((await fetch(base + path, { method })).status, 405);
  for (const headers of [{ Origin: 'https://evil.test' }, { Host: 'evil.test' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }]) {
    // Use raw HTTP: Fetch normalizes forbidden Host headers before transmission.
    const status = await new Promise((resolve, reject) => {
      get(base + path, { headers }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject);
    });
    assert.equal(status, 403, JSON.stringify(headers));
  }
  assert.equal((await fetch(base + '/api/egov/admin')).status, 404);
  for (const suffix of ['&target=http://example.com', '&pageIndex=2', '&searchCnd=1']) assert.equal((await fetch(base + path + suffix)).status, 400);
  for (const bad of [path.replace('pageIndex=1','pageIndex=0'), path.replace('bbsId=BBSMSTR_AAAAAAAAAAAA','bbsId=..%2Fadmin')]) assert.equal((await fetch(base + bad)).status, 400);
  assert.equal(calls, 0);
});
test('upstream redirect is not followed', async context => {
  let targetCalls = 0;
  const target = await listen(context, createServer((_, res) => { targetCalls++; res.end('private'); }));
  const upstream = await listen(context, createServer((_, res) => { res.writeHead(302, { Location: target }); res.end(); }));
  const base = await listen(context, createDevServer({ egovBackend: upstream }));
  assert.equal((await fetch(base + path)).status, 502); assert.equal(targetCalls, 0);
});
test('upstream HTTP errors and HTML are not relayed as a successful payload', async context => {
  let mode = 'http';
  const upstream = await listen(context, createServer((_, res) => {
    res.writeHead(mode === 'http' ? 403 : 200, { 'Content-Type': 'text/html' }); res.end('<h1>PRIVATE-TRACE</h1>');
  }));
  const base = await listen(context, createDevServer({ egovBackend: upstream }));
  let res = await fetch(base + path); assert.equal(res.status, 403); assert.equal((await res.text()).includes('PRIVATE'), false);
  mode = 'html'; res = await fetch(base + path); assert.equal(res.status, 502);
});
test('oversized upstream responses are bounded', async context => {
  const upstream = await listen(context, createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('x'.repeat(2_000_001));
  }));
  const base = await listen(context, createDevServer({ egovBackend: upstream })); const res = await fetch(base + path);
  assert.equal(res.status, 502); assert.deepEqual(await res.json(), { error: 'backend_response_too_large' });
});
test('eGov page uses self-only networking while Workbench keeps networking disabled', async context => {
  const base = await listen(context, createDevServer());
  assert.match((await fetch(base + '/')).headers.get('content-security-policy'), /connect-src 'none'/);
  assert.match((await fetch(base + '/egovframe/')).headers.get('content-security-policy'), /connect-src 'self'/);
  const pending = ['/examples/egovframe/dist/main.js']; const seen = new Set();
  while (pending.length) {
    const pathname = pending.pop(); if (seen.has(pathname)) continue; seen.add(pathname);
    const res = await fetch(base + pathname); assert.equal(res.status, 200, pathname);
    for (const match of (await res.text()).matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)) {
      assert.ok(match[1].startsWith('.')); pending.push(new URL(match[1], base + pathname).pathname);
    }
  }
  assert.ok(seen.has('/packages/data/dist/schema.js'));
  for (const pathname of ['/examples/egovframe/src/board.ts', '/examples/egovframe/dist/board.js.map']) assert.equal((await fetch(base + pathname)).status, 404);
});
