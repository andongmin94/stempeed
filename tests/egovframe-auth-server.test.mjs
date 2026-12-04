// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createEgovDevServer } from '../scripts/serve-egovframe.mjs';
const digest = 'A'.repeat(43) + '=';
const jwt = 'fixture.header.signature';
const profile = { id: 'admin', name: '가상 관리자', roles: ['ROLE_ADMIN'], password: 'NEVER-REFLECT' };
const json = (response, data, status = 200, headers = {}) => { response.writeHead(status, { 'Content-Type': 'application/json', ...headers }); response.end(JSON.stringify(data)); };
async function start(context, server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  context.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}
async function setup(context, config = {}, handler) {
  const calls = [];
  const backend = await start(context, createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    calls.push({ url: req.url, method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString() });
    if (handler) { await handler(req, res); return; }
    if (req.url === '/auth/login-jwt') json(res, { resultCode: '200' }, 200, { 'Set-Cookie': `ACCESS_TOKEN=${jwt}; Path=/; HttpOnly; SameSite=Strict` });
    else if (req.url === '/auth/me') json(res, { resultCode: '200', resultVO: profile });
    else json(res, { resultCode: 200 });
  }));
  const origin = await start(context, createEgovDevServer({ backend, auth: true, ...config }));
  async function call(endpoint, state, { method = endpoint === 'session' ? 'GET' : 'POST', headers = {}, body } = {}) {
    return fetch(`${origin}/api/egov/auth/${endpoint}`, { method,
      headers: { 'X-Stempeed-Request': '1', ...(state ? { Cookie: state.cookie, 'X-Stempeed-CSRF': state.csrf } : {}),
        ...(method === 'POST' ? { Origin: origin, 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  }
  const session = async () => {
    const response = await call('session'); const data = await response.json();
    return { csrf: data.csrf, cookie: response.headers.get('set-cookie')?.split(';')[0], response, data };
  };
  const login = (state, options = {}) => call('login', state, { body: { id: 'admin', password: digest }, ...options });
  return { origin, calls, call, session, login };
}

test('auth is explicitly opt-in and a configured backend is required', async t => {
  const base = await start(t, createEgovDevServer());
  assert.equal((await fetch(base + '/api/egov/auth/session', { headers: { 'X-Stempeed-Request': '1' } })).status, 404);
  const enabled = await start(t, createEgovDevServer({ auth: true }));
  assert.equal((await fetch(enabled + '/api/egov/auth/session', { headers: { 'X-Stempeed-Request': '1' } })).status, 503);
  for (const origin of [base, enabled]) {
    for (const path of ['/tests/auth-live.html', '/tests/auth-live.mjs']) {
      assert.equal((await fetch(origin + path)).status, 404, 'normal developer servers must not expose credential-bearing test harnesses');
    }
  }
});
test('session is HttpOnly, host-only, path-scoped, Strict and no-store', async t => {
  const s = await setup(t); const state = await s.session();
  assert.equal(state.data.authenticated, false); assert.match(state.csrf, /^[a-f0-9]{64}$/);
  const cookie = state.response.headers.get('set-cookie');
  for (const part of ['HttpOnly', 'SameSite=Strict', 'Path=/api/egov/auth']) assert.ok(cookie.includes(part));
  assert.ok(!cookie.includes('Domain=')); assert.equal(state.response.headers.get('cache-control'), 'no-store');
  assert.equal(s.calls.length, 0);
});
test('two loopback ports keep independent browser sessions and logout cookies', async t => {
  const servers = await Promise.all([setup(t), setup(t)]);
  const connected = await Promise.all(servers.map(async server => {
    const login = await server.login(await server.session());
    assert.equal(login.status, 200);
    return { cookie: login.headers.get('set-cookie').split(';')[0], csrf: (await login.json()).csrf };
  }));
  const [first, second] = connected.map(state => state.cookie.split('=')[0]);
  assert.notEqual(first, second);
  const cookie = connected.map(state => state.cookie).join('; ');
  for (const [index, server] of servers.entries()) {
    const body = await (await server.call('session', { ...connected[index], cookie })).json();
    assert.equal(body.authenticated, true);
    assert.equal(body.csrf, connected[index].csrf);
  }
  const logout = await servers[0].call('logout', { ...connected[0], cookie });
  assert.equal(logout.status, 200);
  assert.ok(logout.headers.get('set-cookie').startsWith(first + '=;'));
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await (await servers[1].call('session', { ...connected[1], cookie })).json()).authenticated, true);
});
test('login forwards only the fixed wire contract and rotates session/CSRF', async t => {
  const s = await setup(t); const state = await s.session();
  const response = await s.login(state, { headers: { Authorization: 'Bearer PRIVATE', 'X-Forwarded-Host': 'evil' } });
  assert.equal(response.status, 200);
  const data = await response.json(); assert.equal(data.authenticated, true); assert.notEqual(data.csrf, state.csrf);
  const cookie = response.headers.get('set-cookie').split(';')[0]; assert.notEqual(cookie, state.cookie); assert.ok(!cookie.includes(jwt));
  assert.deepEqual(data.user, { id: 'admin', name: '가상 관리자', roles: ['ROLE_ADMIN'] });
  assert.ok(!JSON.stringify(data).includes('NEVER')); assert.ok(!JSON.stringify(data).includes(jwt));
  assert.deepEqual(JSON.parse(s.calls[0].body), { id: 'admin', password: digest, userSe: 'USR' });
  assert.equal(s.calls[0].headers.cookie, undefined); assert.equal(s.calls[0].headers.authorization, undefined);
  assert.equal(s.calls[1].headers.cookie, `ACCESS_TOKEN=${jwt}`); assert.equal(s.calls[1].headers.authorization, undefined);
  assert.equal((await s.login(state)).status, 401, 'old session cannot log in');
  const fresh = { cookie, csrf: data.csrf };
  assert.equal((await (await s.call('session', fresh)).json()).authenticated, true);
  const count = s.calls.length;
  const logout = await s.call('logout', fresh); assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(s.calls.length, count, 'local logout deletes vault credential without pretending JWT revocation');
  assert.equal((await s.login(fresh)).status, 401);
});
test('CSRF and simple/cross-origin requests fail before contacting upstream', async t => {
  const s = await setup(t); const state = await s.session();
  for (const headers of [
    { 'X-Stempeed-Request': '' }, { Origin: '' }, { Origin: 'https://evil.example' },
    { 'X-Stempeed-CSRF': '' }, { 'X-Stempeed-CSRF': 'b'.repeat(64) }, { 'X-Stempeed-CSRF': 'é'.repeat(64) },
    { 'Sec-Fetch-Site': 'same-site' }, { 'Sec-Fetch-Site': 'cross-site' },
  ]) assert.equal((await s.login(state, { headers })).status, 403);
  assert.equal((await s.login(state, { headers: { 'Content-Type': 'text/plain' } })).status, 400);
  assert.equal(s.calls.length, 0);
});
test('methods, queries and arbitrary auth paths cannot become a general proxy', async t => {
  const s = await setup(t); const state = await s.session();
  assert.equal((await s.call('logout', state, { method: 'GET' })).status, 405);
  assert.equal((await s.call('login?url=https://example.test', state)).status, 404);
  assert.equal((await s.call('admin', state)).status, 404);
  assert.equal((await s.call('session', state, { method: 'POST' })).status, 405);
  assert.equal(s.calls.length, 0);
});
test('login rejects unbounded/extra/plain credentials and never echoes them', async t => {
  const s = await setup(t);
  for (const body of [{ id: 'admin', password: 'SECRET' }, { id: 'admin', password: digest, roles: ['ROLE_ADMIN'] },
    { id: '../admin', password: digest }, 'SECRET-NOT-JSON', { id: 'a'.repeat(5000), password: digest }]) {
    const state = await s.session(); const response = await s.login(state, { body });
    assert.equal(response.status, 400); assert.ok(!(await response.text()).includes('SECRET'));
  }
  assert.equal(s.calls.length, 0);
});
test('upstream login failure is not success and cookies are not accepted on failure', async t => {
  const s = await setup(t, {}, (req, res) => json(res, { resultCode: '300', resultMessage: 'PRIVATE' }, 200, { 'Set-Cookie': `ACCESS_TOKEN=${jwt}; HttpOnly` }));
  const state = await s.session(); const response = await s.login(state);
  assert.equal(response.status, 401); assert.equal(response.headers.get('set-cookie'), null);
  assert.ok(!(await response.text()).includes('PRIVATE')); assert.equal(s.calls.length, 1);
});
test('malformed upstream token/profile/JSON and redirects fail closed', async t => {
  for (const mode of ['token', 'profile', 'json', 'redirect', 'huge']) {
    const s = await setup(t, {}, (req, res) => {
      if (mode === 'redirect') { res.writeHead(302, { Location: '/admin' }); res.end(); }
      else if (mode === 'json') { res.end('PRIVATE'); }
      else if (mode === 'huge') json(res, { padding: 'x'.repeat(70000) });
      else if (req.url === '/auth/login-jwt') json(res, { resultCode: '200' }, 200, { 'Set-Cookie': `ACCESS_TOKEN=${mode === 'token' ? 'bad' : jwt}; HttpOnly` });
      else json(res, { resultCode: '200', resultVO: { ...profile, roles: 'ADMIN' } });
    });
    const state = await s.session(); const response = await s.login(state);
    assert.equal(response.status, 502, mode); assert.ok(!(await response.text()).includes(jwt));
    assert.ok(s.calls.every(call => call.url !== '/admin'));
    assert.equal((await (await s.call('session', state)).json()).authenticated, false);
  }
});
test('backend expiration reported via body 401 clears authenticated state', async t => {
  let expired = false;
  const s = await setup(t, {}, (req, res) => req.url === '/auth/login-jwt'
    ? json(res, { resultCode: '200' }, 200, { 'Set-Cookie': `ACCESS_TOKEN=${jwt}; HttpOnly` })
    : json(res, expired ? { resultCode: '401' } : { resultCode: '200', resultVO: profile }));
  const anon = await s.session(); const response = await s.login(anon); const data = await response.json();
  const state = { csrf: data.csrf, cookie: response.headers.get('set-cookie').split(';')[0] };
  expired = true;
  assert.equal((await (await s.call('session', state)).json()).authenticated, false);
});
test('timeout does not leak credentials or leave session busy', async t => {
  const s = await setup(t, { timeoutMs: 30 }, () => {}); const state = await s.session();
  assert.equal((await s.login(state)).status, 504);
  assert.equal((await (await s.call('session', state)).json()).authenticated, false);
});
test('session expiry, capacity, duplicate cookies and cross-session CSRF are enforced', async t => {
  const limited = await setup(t, { authOptions: { maxSessions: 1 } });
  await limited.session(); assert.equal((await limited.call('session')).status, 503);
  const s = await setup(t); const one = await s.session(); const two = await s.session();
  assert.equal((await s.login({ cookie: one.cookie, csrf: two.csrf })).status, 403);
  assert.equal((await s.login({ cookie: `${one.cookie}; ${one.cookie}`, csrf: one.csrf })).status, 401);
  const exp = await setup(t, { authOptions: { ttlMs: 30 } }); const state = await exp.session();
  await new Promise(resolve => setTimeout(resolve, 50)); assert.equal((await exp.login(state)).status, 401);
});
test('burst limit blocks login attempts before upstream', async t => {
  const s = await setup(t, {}, (req, res) => json(res, { resultCode: '300' })); const state = await s.session();
  for (let i = 0; i < 5; i++) assert.equal((await s.login(state)).status, 401);
  assert.equal((await s.login(state)).status, 429); assert.equal(s.calls.length, 5);
});
test('logout during delayed login prevents later session resurrection', async t => {
  let release; let entered;
  const arrival = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const s = await setup(t, {}, async (req, res) => {
    entered(); await gate;
    json(res, { resultCode: '200' }, 200, { 'Set-Cookie': `ACCESS_TOKEN=${jwt}; HttpOnly` });
  });
  const state = await s.session(); const pending = s.login(state); await arrival;
  assert.equal((await s.call('logout', state)).status, 200); release();
  const response = await pending; assert.notEqual(response.status, 200); assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await s.login(state)).status, 401);
});
