// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createEgovDevServer } from '../scripts/serve-egovframe.mjs';

const path = '/api/egov/auth/articles/BBS_TEST/12';
const article = { boardId: 'BBS_TEST', articleId: 12, title: '제목', body: '본문', version: '0' };
const jwt = 'mock.example.signature';
function sendJson(response, value, status = 200, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  response.end(JSON.stringify(value));
}
async function listen(t, server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}
async function fixture(t, handleArticle = (_request, response) => sendJson(response, article), options = {}) {
  const calls = [];
  const backend = await listen(t, createServer(async (request, response) => {
    if (request.url === '/auth/login-jwt') {
      sendJson(response, { resultCode: '200' }, 200, { 'Set-Cookie': `ACCESS_TOKEN=${jwt}; HttpOnly` }); return;
    }
    if (request.url === '/auth/me') {
      sendJson(response, { resultCode: '200', resultVO: { id: 'fixture', name: '예제', roles: [] } }); return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const call = { url: request.url, method: request.method, headers: request.headers, body: Buffer.concat(chunks).toString('utf8') };
    calls.push(call);
    await handleArticle(call, response);
  }));
  const origin = await listen(t, createEgovDevServer({ backend, auth: true, editor: true, ...options }));
  const anonymous = await fetch(origin + '/api/egov/auth/session', { headers: { 'X-Stempeed-Request': '1' } });
  const sessionHeaders = async response => ({
    Cookie: response.headers.get('set-cookie').split(';')[0],
    'X-Stempeed-CSRF': (await response.json()).csrf,
    'X-Stempeed-Request': '1',
  });
  const anonymousHeaders = await sessionHeaders(anonymous);
  const login = await fetch(origin + '/api/egov/auth/login', {
    method: 'POST', headers: { ...anonymousHeaders, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'fixture', password: 'A'.repeat(43) + '=' }),
  });
  assert.equal(login.status, 200);
  const headers = await sessionHeaders(login);
  const get = (overrides = {}) => fetch(origin + path, { headers: { ...headers, ...overrides } });
  const patch = (fields = { title: '수정', body: '내용' }, overrides = {}) => fetch(origin + path, {
    method: 'PATCH', headers: { ...headers, Origin: origin, 'Content-Type': 'application/json', 'If-Match': '"0"', ...overrides },
    body: typeof fields === 'string' ? fields : JSON.stringify(fields),
  });
  return { origin, backend, calls, headers, previousCsrf: anonymousHeaders['X-Stempeed-CSRF'], get, patch };
}

test('article editing requires auth, editor and a configured backend on the normal page', async t => {
  const app = await fixture(t, undefined, { authTests: true });
  assert.match(await (await fetch(app.origin + '/')).text(), /<main\b[^>]*data-article-editor="enabled"/);
  assert.doesNotMatch(await (await fetch(app.origin + '/tests/auth-live.html')).text(), /data-article-editor="enabled"/);
  for (const options of [{ auth: true, editor: false, backend: app.backend }, { auth: false, editor: true, backend: app.backend }, { auth: true, editor: true }]) {
    const origin = await listen(t, createEgovDevServer(options));
    assert.doesNotMatch(await (await fetch(origin)).text(), /data-article-editor="enabled"/);
    assert.equal((await fetch(origin + path, { headers: app.headers })).status, 404);
  }
});

test('authenticated article bridge sends the vault cookie and projects the Java detail DTO', async t => {
  const app = await fixture(t, (call, response) => {
    const fields = call.body ? JSON.parse(call.body) : {};
    sendJson(response, { ...article, ...fields, version: call.method === 'PATCH' ? '9007199254740993' : '0', hidden: 'private' },
      200, { 'Set-Cookie': 'unexpected=fixture', 'X-Private': 'fixture' });
  });
  const get = await app.get({ Authorization: 'Bearer fixture', 'X-Forwarded-Host': 'fixture.invalid', Cookie: app.headers.Cookie + '; extra=discard' });
  assert.equal(get.status, 200); assert.deepEqual(await get.json(), article); assert.equal(get.headers.get('etag'), '"0"');
  const fields = { title: '  수정  ', body: '  내용  ' };
  const patch = await app.patch(fields, { Authorization: 'ignored', 'X-Forwarded-Host': 'ignored' });
  assert.equal(patch.status, 200); assert.deepEqual(await patch.json(), { ...article, ...fields, version: '9007199254740993' });
  assert.equal(patch.headers.get('etag'), '"9007199254740993"');
  for (const response of [get, patch]) {
    assert.equal(response.headers.get('set-cookie'), null); assert.equal(response.headers.get('x-private'), null);
  }
  assert.deepEqual(app.calls.map(call => [call.url, call.method]), [['/stempeed/articles/BBS_TEST/12', 'GET'], ['/stempeed/articles/BBS_TEST/12', 'PATCH']]);
  for (const { headers } of app.calls) {
    assert.equal(headers.cookie, `ACCESS_TOKEN=${jwt}`); assert.equal(headers.authorization, undefined);
    assert.equal(headers['x-forwarded-host'], undefined); assert.equal(headers['x-stempeed-csrf'], undefined);
  }
  assert.equal(app.calls[1].headers['if-match'], '"0"');
  assert.deepEqual(JSON.parse(app.calls[1].body), fields);
});

test('article detail binds a supplied session token and supports direct authenticated reads', async t => {
  const app = await fixture(t);
  const stale = await app.get({ 'X-Stempeed-CSRF': app.previousCsrf });
  assert.equal(stale.status, 401);
  assert.deepEqual(await stale.json(), { error: 'session_changed' });
  assert.equal(app.calls.length, 0);

  const bound = await app.get();
  assert.equal(bound.status, 200);
  assert.deepEqual(await bound.json(), article);
  const direct = await fetch(app.origin + path, { headers: { Cookie: app.headers.Cookie, 'X-Stempeed-Request': '1' } });
  assert.equal(direct.status, 200);
  assert.deepEqual(await direct.json(), article);
  assert.deepEqual(app.calls.map(call => call.method), ['GET', 'GET']);
});

test('article method, session, CSRF and fixed resource boundaries precede upstream access', async t => {
  const app = await fixture(t);
  assert.equal((await app.get({ Cookie: '' })).status, 401);
  assert.equal((await app.get({ 'X-Stempeed-Request': '' })).status, 403);
  for (const header of [{ Origin: '' }, { Origin: 'http://example.test' }, { 'X-Stempeed-CSRF': '' }, { 'Sec-Fetch-Site': 'same-site' }]) {
    assert.equal((await app.patch(undefined, header)).status, 403);
  }
  for (const target of [path + '?page=1', path + '/other', path.replace('/12', '/0'), path.replace('/12', '/9007199254740992')]) {
    assert.equal((await fetch(app.origin + target, { headers: app.headers })).status, 404);
  }
  const post = await fetch(app.origin + path, { method: 'POST', headers: app.headers });
  assert.equal(post.status, 405); assert.equal(post.headers.get('allow'), 'GET, PATCH');
  assert.equal(app.calls.length, 0);
});

test('article PATCH accepts only two bounded nonblank strings and a single strong decimal version', async t => {
  const app = await fixture(t);
  const noVersion = await fetch(app.origin + path, { method: 'PATCH', headers: { ...app.headers, Origin: app.origin } });
  assert.equal(noVersion.status, 428);
  for (const version of ['0', '"01"', 'W/"1"', '"0", "1"', '*']) {
    assert.equal((await app.patch(undefined, { 'If-Match': version })).status, 400);
  }
  for (const data of [null, { title: ' ', body: 'ok' }, { title: 'ok', body: ' \t' }, { title: 'a'.repeat(101), body: 'b' },
    { title: 'a', body: 'b'.repeat(4001) }, { title: 'a', body: 'b', author: 'fixture' }, { title: 'a' }, 'invalid', ' '.repeat(33000)]) {
    assert.equal((await app.patch(data)).status, 400);
  }
  assert.equal((await app.patch(undefined, { 'Content-Type': 'text/plain' })).status, 400);
  assert.equal(app.calls.length, 0);
});

test('article bridge preserves denial, conflict and uncertain 5xx statuses without upstream bodies', async t => {
  let status;
  const app = await fixture(t, (_call, response) => sendJson(response, { error: 'private upstream detail' }, status));
  for (status of [403, 404, 412, 428, 500, 503, 401]) {
    const response = await app.patch();
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: status >= 500 ? 'article_unavailable' : 'article_rejected' });
  }
  assert.equal((await app.get()).status, 401);
  assert.equal(app.calls.length, 7);
});

test('article response must confirm the same resource and version before reporting success', async t => {
  let detail = {};
  let status = 200;
  const app = await fixture(t, (_call, response) => sendJson(response, detail, status));
  for (detail of [{ ...article, articleId: 13 }, { ...article, boardId: 'OTHER' }, { ...article, version: 2 },
    { ...article, version: '01' }, { ...article, body: null }, { ...article, body: 'x'.repeat(66000) }]) {
    assert.equal((await app.patch()).status, 502);
  }
  detail = article; status = 202;
  assert.equal((await app.patch()).status, 502);
});

test('a write with a lost upstream response remains uncertain and is not retried', async t => {
  const app = await fixture(t, () => {}, { timeoutMs: 1000 });
  const response = await app.patch();
  assert.equal(response.status, 504);
  assert.equal(app.calls.length, 1);
});

test('logout cancels a pending article response and the old session cannot reopen it', async t => {
  let notifyArrival;
  const arrived = new Promise(resolve => { notifyArrival = resolve; });
  const app = await fixture(t, () => { notifyArrival(); });
  const pending = app.patch();
  await arrived;
  const logout = await fetch(app.origin + '/api/egov/auth/logout', { method: 'POST', headers: { ...app.headers, Origin: app.origin } });
  assert.equal(logout.status, 200);
  assert.equal((await pending).status, 504);
  assert.equal((await app.get()).status, 401);
  assert.equal(app.calls.length, 1);
});

test('an expired server session cannot save an article previously opened in the same browser', async t => {
  const ttlMs = 60000;
  const app = await fixture(t, undefined, { authOptions: { ttlMs } });
  assert.equal((await app.get()).status, 200);
  const expired = Date.now() + ttlMs;
  t.mock.method(Date, 'now', () => expired);
  assert.equal((await app.patch()).status, 401);
  assert.deepEqual(app.calls.map(call => call.method), ['GET']);
});
