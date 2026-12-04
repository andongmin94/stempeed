// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { AuthClient, AuthError, loginDigest } from '../examples/egovframe/dist/auth-client.js';
const csrf = 'a'.repeat(64);
const anonymous = () => ({ authenticated: false, csrf });
const member = () => ({ authenticated: true, csrf, user: { id: 'demo', name: '<b>가상</b>', roles: ['ROLE_USER'] } });
const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

test('login wire digest matches SHA256(id UTF8 + password UTF8) Base64', async () => {
  const expected = createHash('sha256').update('demo가상-password').digest('base64');
  assert.equal(await loginDigest('demo', '가상-password'), expected);
  await assert.rejects(() => loginDigest('../bad', 'pw'), AuthError);
  await assert.rejects(() => loginDigest('demo', ''), AuthError);
});
test('client validates sessions and uses same-origin cookies, no bearer/browser storage', async () => {
  const calls = [];
  const client = new AuthClient(async (url, init) => { calls.push({ url, init }); return response(url.endsWith('login') ? member() : anonymous()); });
  assert.equal(client.state.status, 'unknown'); await client.refresh(); assert.equal(client.canLogin, true);
  await client.login('demo', 'FAKE-PASSWORD'); assert.equal(client.state.status, 'authenticated');
  assert.ok(Object.isFrozen(client.state.user.roles));
  const login = calls[1]; assert.equal(login.init.credentials, 'same-origin');
  assert.equal(login.init.headers['X-Stempeed-CSRF'], csrf); assert.equal(login.init.headers.Authorization, undefined);
  assert.ok(!login.init.body.includes('FAKE-PASSWORD')); assert.equal(JSON.parse(login.init.body).id, 'demo');
  assert.ok(!JSON.stringify(client.state).includes(csrf)); client.dispose(); assert.equal(client.state.status, 'unknown');
});
test('disabled endpoint is explicit, not a mock authenticated session', async () => {
  const client = new AuthClient(async () => response({}, 404)); await client.refresh();
  assert.equal(client.state.status, 'disabled'); assert.equal(client.canLogin, false);
  await assert.rejects(() => client.login('demo', 'p'), AuthError);
});
test('drafts lock with the outgoing session still visible on account change or failed refresh', async () => {
  let data = member();
  const outgoing = [];
  const client = new AuthClient(async () => response(data), 12000, () => outgoing.push(client.editorSession.userId));
  await client.refresh();
  await client.refresh();
  assert.deepEqual(outgoing, []);
  data = { ...member(), user: { ...member().user, id: 'another' } };
  await client.refresh();
  assert.deepEqual(outgoing, ['demo']);
  data = {};
  await assert.rejects(() => client.refresh(), AuthError);
  assert.deepEqual(outgoing, ['demo', 'another']);
  assert.equal(client.editorSession, undefined);
});
test('malformed auth data and HTTP failure clear stale permissions', async () => {
  for (const data of [{}, { authenticated: true, csrf }, { ...member(), csrf: 'x' },
    { ...member(), user: { ...member().user, roles: ['WRONG'] } }]) {
    const client = new AuthClient(async () => response(data));
    await assert.rejects(() => client.refresh()); assert.equal(client.state.status, 'unknown');
  }
  let fail = false;
  const client = new AuthClient(async () => fail ? response({ private: 'SECRET' }, 401) : response(member()));
  await client.refresh(); fail = true;
  await assert.rejects(() => client.refresh(), error => error instanceof AuthError && error.status === 401 && !String(error).includes('SECRET'));
  assert.equal(client.state.status, 'unknown'); assert.equal(client.canLogin, false);
});
test('login/refresh are serialized and logout invalidates an ignored abort response', { timeout: 5000 }, async context => {
  let release; let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const client = new AuthClient(async (url) => {
    if (url.endsWith('login')) return new Promise(resolve => { release = () => resolve(response(member())); entered(); });
    if (url.endsWith('logout')) return response({ authenticated: false });
    return response(anonymous());
  });
  context.after(() => client.dispose());
  await client.refresh(); const pending = client.login('demo', 'p');
  const rejected = assert.rejects(pending, AuthError);
  // Wait for the actual mocked request, not an assumption about Web Crypto scheduling.
  await started;
  await assert.rejects(() => client.refresh(), error => error.kind === 'busy');
  await client.logout(); release(); await rejected;
  assert.equal(client.state.status, 'anonymous'); assert.equal(client.canLogin, false);
});
test('dispose during password hashing never sends credentials', async () => {
  let calls = 0;
  const client = new AuthClient(async () => { calls++; return response(anonymous()); });
  await client.refresh(); const pending = client.login('demo', 'p'); client.dispose();
  await assert.rejects(() => pending); assert.equal(calls, 1);
});
test('a host logout invalidates editor access even when an older session response arrives last', async () => {
  let finish;
  const late = new Promise(resolve => { finish = resolve; });
  const replies = [response(member()), late, response(anonymous())];
  const client = new AuthClient(async () => replies.shift());
  await client.refresh();
  assert.equal(client.editorSession.userId, 'demo');
  const previous = assert.rejects(client.refresh(), AuthError);
  client.invalidate();
  assert.equal(client.editorSession, undefined);
  await client.refresh();
  finish(response(member()));
  await previous;
  assert.equal(client.state.status, 'anonymous');
  assert.equal(client.editorSession, undefined);
  client.dispose();
});
test('abort timeout clears metadata and failed logout is unknown, not falsely complete', async () => {
  let hang = false;
  const client = new AuthClient(async (_url, init) => {
    if (!hang) return response(member());
    return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('timeout'))));
  }, 20);
  await client.refresh(); hang = true; await assert.rejects(() => client.logout()); assert.equal(client.state.status, 'unknown');
});

test('browser auth verifier rejects non-test destinations before launching a browser', async () => {
  const { chromeAuthCheck } = await import('../scripts/chrome-auth-check.mjs');
  for (const url of ['https://example.test/tests/auth-live.html', 'http://127.0.0.1:4174/',
    'http://127.0.0.1:4174/tests/auth-live.html?token=x']) await assert.rejects(() => chromeAuthCheck(url), TypeError);
});
