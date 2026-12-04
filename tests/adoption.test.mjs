// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createEgovDevServer, backendOrigin } from '../scripts/serve-egovframe.mjs';
import { chromeChecks } from '../scripts/chrome-auth-check.mjs';
import { testIssuer } from './fixtures/oauth-issuer.mjs';
import { ssoGateway } from '../integrations/sso/authorization-code.mjs';
import { assignmentAssistant, pairingCode } from '../integrations/assistant/approval.mjs';

async function listen(t, server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return 'http://127.0.0.1:' + server.address().port;
}

async function pilot(t) {
  const auditDir = await mkdtemp(join(tmpdir(), 'stempeed-audit-'));
  t.after(() => rm(auditDir, { recursive: true, force: true }));
  const audit = join(auditDir, 'audit.jsonl');
  const java = backendOrigin(process.env.STEMPEED_PILOT_TEST_JAVA);
  const backend = java ?? await listen(t, createServer((req, res) => {
    if (req.headers.cookie !== 'ACCESS_TOKEN=test.token.fixture') { res.writeHead(401); res.end(); return; }
    const data = req.url === '/auth/me' ? { resultCode: '200', resultVO: { id: 'user', name: '시험', roles: ['ROLE_USER'] } } :
      { rows: [{ id: 1, taskName: '합성 배정', estimatedHours: 3, version: '0' }, { id: 2, taskName: '시험', estimatedHours: null, version: '0' }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data));
  }));
  const issuer = testIssuer(async () => {
    if (!java) return 'test.token.fixture';
    // Public account in the reviewed upstream sample. No credentials enter the browser or audit.
    const password = createHash('sha256').update('user' + 'User@1234').digest('base64');
    const res = await fetch(java + '/auth/login-jwt', { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'user', userSe: 'USR', password }) });
    assert.equal((await res.json()).resultCode, '200');
    const cookie = res.headers.getSetCookie().find(value => value.startsWith('ACCESS_TOKEN='));
    assert.ok(cookie); return cookie.split(';')[0].slice('ACCESS_TOKEN='.length);
  });
  const authority = await listen(t, issuer.server);
  const sso = { issuer: authority, authorize: authority + '/authorize', token: authority + '/token', clientId: 'pilot' };
  const origin = await listen(t, createEgovDevServer({ backend, auth: true, editor: true, sso, assistantAudit: audit }));
  issuer.register(origin);
  async function browser() {
    let cookie;
    let csrf;
    async function call(path, body) {
      const response = await fetch(origin + '/api/egov/auth/' + path, { method: body === undefined ? 'GET' : 'POST',
        headers: { 'X-Stempeed-Request': '1', Origin: origin, 'Content-Type': 'application/json',
          ...(cookie && { Cookie: cookie }), ...(csrf && { 'X-Stempeed-CSRF': csrf }) }, body: JSON.stringify(body) });
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      const data = await response.json();
      if (data.csrf) csrf = data.csrf;
      return { response, data };
    }
    await call('session');
    async function start() {
      const { data } = await call('sso/start', {});
      const authorization = await fetch(data.url, { redirect: 'manual' });
      assert.equal(authorization.status, 302);
      return Object.fromEntries(new URL(authorization.headers.get('location')).searchParams);
    }
    return { call, start };
  }
  return { audit, origin, browser, sso };
}

test('SSO binds authorization to the initiating session, PKCE, issuer and one-time code', async t => {
  const { browser, origin, sso } = await pilot(t);
  assert.throws(() => ssoGateway({ ...sso, token: 'http://example.invalid/token' }));
  const user = await browser();
  const other = await browser();
  const grant = await user.start();
  assert.equal((await other.call('sso/finish', grant)).response.status, 400);
  assert.equal((await user.call('sso/finish', { ...grant, iss: 'wrong' })).response.status, 400);
  const next = await user.start();
  assert.equal((await user.call('sso/finish', next)).data.user.id, 'user');
  assert.equal((await user.call('assignments')).data.rows.length, 2);
  assert.equal((await user.call('sso/finish', next)).response.status, 409);
  await user.call('logout', {});
  assert.equal((await user.call('assignments')).response.status, 401);
  assert.equal((await (await browser()).call('sso/finish', next)).response.status, 400);
  assert.equal((await fetch(origin + '/sso/return', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 200);
});

test('SSO callback reports cancellation in a signed-in tab and approval UI reports a pending grant', {
  skip: process.env.STEMPEED_BROWSER_CHECK !== '1',
}, async t => {
  const { origin } = await pilot(t);
  async function exercise() {
    const popup = window.open('/sso/', '_blank');
    if (!popup) return { pass: false, checks: 0, stage: 'popup_blocked' };
    async function waitFor(condition) {
      for (let attempt = 0; attempt < 160; attempt++) {
        // The issuer and the application occupy different origins during navigation.
        try { if (condition()) return; }
        catch (error) { if (error.name !== 'SecurityError') throw error; }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error('SSO page did not reach the expected state');
    }
    const message = () => popup.document.querySelector('#message')?.textContent ?? '';
    try {
      await waitFor(() => popup.document.querySelector('#sso-start:enabled'));
      popup.document.querySelector('#sso-start').click();
      await waitFor(() => message().includes('user 계정으로 로그인했습니다.'));
      popup.location.href = '/sso/return?error=access_denied';
      await waitFor(() => message().includes('취소') && message().includes('현재 로그인 계정은 user'));
      popup.location.href = '/sso/return?code=unused&state=unused&iss=unused';
      await waitFor(() => message().includes('이번 기관 인증을 적용하지 않았습니다.') && message().includes('user'));
      popup.location.href = '/assistant/';
      await waitFor(() => popup.document.querySelector('#approve button:enabled'));
      const form = popup.document.querySelector('#approve');
      const code = popup.document.querySelector('#code');
      code.value = 'aaaaaaaaaaaaaaaa';
      form.requestSubmit();
      await waitFor(() => message().includes('1회 조회를 승인했습니다.'));
      code.value = 'bbbbbbbbbbbbbbbb';
      form.requestSubmit();
      await waitFor(() => message().includes('대기 중인 승인이 있습니다.'));
      return { pass: true, checks: 5, stage: 'sso_callback' };
    } finally { popup.close(); }
  }
  const result = await chromeChecks(origin + '/board-list', '/board-list', ['(' + exercise + ')()'], { userGesture: true });
  assert.ok(result.pass, result.stage);
});

test('opt-in MCP stdio requires separate user approval and returns only the authorized aggregate, once', async t => {
  const { browser, origin, audit } = await pilot(t);
  const user = await browser();
  const client = spawn(process.execPath, [fileURLToPath(new URL('../integrations/assistant/stdio.mjs', import.meta.url))], {
    env: { ...process.env, STEMPEED_ASSISTANT_ORIGIN: origin }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = new Promise(resolve => client.once('close', resolve));
  t.after(async () => { client.stdin.end(); await exited; });
  const lines = createInterface({ input: client.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params) {
    const seq = ++id;
    client.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: seq, method, params }) + '\n');
    const reply = JSON.parse((await lines.next()).value);
    assert.equal(reply.id, seq); return reply;
  }
  const tool = async name => (await rpc('tools/call', { name, arguments: {} })).result;
  assert.equal((await rpc('initialize', { protocolVersion: '2025-11-25' })).result.protocolVersion, '2025-11-25');
  client.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  assert.equal((await rpc('tools/list')).result.tools.length, 2);
  assert.equal((await rpc('tools/call', { name: 'read_approved_summary', arguments: { user: 'other' } })).error.code, -32602);
  const request = async () => (await tool('request_assignment_summary')).content[0].text.match(/코드 ([a-f0-9]{16})/)[1];
  const code = await request();
  assert.equal((await tool('read_approved_summary')).isError, true);
  assert.equal((await user.call('assistant/approve', { code })).response.status, 401);
  await user.call('sso/finish', await user.start());
  const rows = (await user.call('assignments')).data.rows;
  assert.equal((await user.call('assistant/approve', { code })).data.approved, true);
  assert.equal(await request(), code, 'repeating a pending request keeps its approved pairing code');
  const otherCode = code === 'aaaaaaaaaaaaaaaa' ? 'bbbbbbbbbbbbbbbb' : 'aaaaaaaaaaaaaaaa';
  assert.equal((await user.call('assistant/approve', { code: otherCode })).response.status, 409);
  assert.deepEqual(JSON.parse((await tool('read_approved_summary')).content[0].text), {
    assignments: 2, estimatedHours: rows.reduce((sum, row) => sum + (row.estimatedHours ?? 0), 0),
  });
  assert.equal((await tool('read_approved_summary')).isError, true);
  const next = await request();
  assert.notEqual(next, code, 'a completed read starts a new request');
  assert.equal((await user.call('assistant/approve', { code: next })).response.status, 200);
  await user.call('logout', {});
  assert.equal((await tool('read_approved_summary')).isError, true);
  const events = (await readFile(audit, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events.map(entry => entry.event), ['approved', 'requested', 'released', 'approved']);
  assert.ok(events.every(entry => entry.actor === 'user' && !JSON.stringify(entry).includes(code)));
});

test('an expired approval in another session cannot hide a newly approved code', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'stempeed-grant-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const assistant = assignmentAssistant(join(dir, 'audit'));
  const secret = 'b'.repeat(64);
  const code = pairingCode(secret);
  const makeSession = userId => ({ token: 'synthetic', userId, editorAccess: new AbortController(), expires: Date.now() + 30000 });
  const previous = makeSession('first');
  const current = makeSession('second');
  const sessions = new Map([['old', previous], ['new', current]]);
  assert.equal(assistant.approve(previous, sessions, code), 200);
  assert.equal(assistant.approve(current, sessions, code), 409);
  previous.grant.until = Date.now() - 1;
  assert.equal(assistant.approve(current, sessions, code), 200);
  const backend = await listen(t, createServer((_req, res) => res.end('{}')));
  const rows = [{ id: 1, taskName: '시험', estimatedHours: 7, version: '1' }];
  assert.deepEqual(await assistant.redeem(secret, sessions, backend, 1000, async response => {
    await response.text(); return { rows };
  }), { assignments: 1, estimatedHours: 7 });
  const events = (await readFile(join(dir, 'audit'), 'utf8')).trim().split('\n').map(line => JSON.parse(line).event);
  assert.deepEqual(events, ['approved', 'expired', 'approved', 'requested', 'released']);
});
