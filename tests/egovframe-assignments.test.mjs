// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { AssignmentsClient, parseAssignmentRows } from '../examples/egovframe/dist/assignments-client.js';
import { createEgovDevServer } from '../scripts/serve-egovframe.mjs';
import { deferred } from './fixtures/egovframe.mjs';

const first = { id: 1, taskName: '검토', estimatedHours: 3, version: '0' };
const second = { id: 2, taskName: '확인', estimatedHours: null, version: '0' };
const session = { userId: 'demo-owner', csrf: 'a'.repeat(64) };
const response = (rows, status = 200) => Response.json({ rows }, { status });
const ack = (row, changes = {}) => ({ ...row, ...changes, version: String(BigInt(row.version) + 1n) });

test('assignment paste is atomic, joins edits by stable ID, and retains explicit zero and null', async () => {
  const client = new AssignmentsClient(() => session, async (url, init) => {
    assert.equal(url, '/api/egov/auth/assignments');
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.headers['X-Stempeed-CSRF'], session.csrf);
    return response([first, second]);
  });
  assert.equal(client.canEdit, false);
  assert.equal(client.canSubmit, false);
  assert.equal(await client.refresh(), 'ready');
  assert.equal(client.canSubmit, true);
  assert.equal(client.canSave, false);
  assert.equal(client.editMany([{ id: 1, patch: { taskName: 'valid' } }, { id: 2, patch: { estimatedHours: 1.5 } }]), false);
  assert.deepEqual(client.rows, [first, second]);
  assert.equal(client.editMany([
    { id: 1, patch: { taskName: '새 검토' } }, { id: 2, patch: { estimatedHours: 0 } },
    { id: 1, patch: { estimatedHours: null } },
  ]), true);
  assert.deepEqual(client.rows, [{ ...first, taskName: '새 검토', estimatedHours: null }, { ...second, estimatedHours: 0 }]);
  assert.equal(client.dirty, true);
  assert.equal(client.discard(), 'ready');
  assert.deepEqual(client.rows, [first, second]);
  assert.equal(client.edit(1, { taskName: ' ' }), true);
  assert.equal(await client.save(), 'invalid');
});

test('valid batch acknowledgement preserves edits on submitted and unsent rows during the save', async () => {
  const pending = deferred();
  const later = { id: 3, taskName: '공용', estimatedHours: 15, version: '0' };
  const client = new AssignmentsClient(() => session, async (_url, init) => {
    if (init.method === 'GET') return response([first, second, later]);
    assert.deepEqual(JSON.parse(init.body), { changes: [{ ...first, estimatedHours: 20 }, { ...second, taskName: '전송' }] });
    return pending.promise;
  });
  await client.refresh();
  client.edit(1, { estimatedHours: 20 });
  client.edit(2, { taskName: '전송' });
  const saving = client.save();
  assert.equal(client.saving, true);
  assert.equal(client.canEdit, true);
  client.edit(1, { estimatedHours: first.estimatedHours });
  client.edit(3, { taskName: '추가 작업' });
  pending.resolve(response([ack(second, { taskName: '전송' }), ack(first, { estimatedHours: 20 })]));
  assert.equal(await saving, 'saved');
  assert.deepEqual(client.rows, [ack(first), ack(second, { taskName: '전송' }), { ...later, taskName: '추가 작업' }]);
  assert.equal(client.dirty, true);
  client.discard();
  assert.deepEqual(client.rows, [ack(first, { estimatedHours: 20 }), ack(second, { taskName: '전송' }), later]);
});

test('conflict locks resubmission, and explicit reconciliation keeps prior changes while taking unrelated changes', async () => {
  let latest = [first, second];
  let patchCount = 0;
  let failRefresh = false;
  const client = new AssignmentsClient(() => session, async (_url, init) => {
    if (init.method === 'GET') return failRefresh ? new Response(null, { status: 503 }) : response(latest);
    patchCount++;
    if (patchCount === 1) return new Response(null, { status: 412 });
    const sent = JSON.parse(init.body).changes;
    assert.deepEqual(sent, [ack(first, { taskName: '다른 사람의 제목', estimatedHours: 7 }), { ...second, taskName: '내 작업' }]);
    return response(sent.map(row => ack(row)));
  });
  await client.refresh();
  client.editMany([{ id: 1, patch: { estimatedHours: 7 } }, { id: 2, patch: { taskName: '내 작업' } }]);
  assert.equal(await client.save(), 'conflict');
  assert.equal(client.canEdit, true);
  assert.equal(client.canSubmit, false);
  assert.equal(client.canSave, false);
  assert.equal(await client.save(), 'refresh_required');
  assert.equal(patchCount, 1);
  latest = [ack(first, { taskName: '다른 사람의 제목' }), second];
  assert.equal(await client.refresh(), 'reconcile');
  assert.deepEqual(client.remote, latest);
  assert.equal(client.rows[0].taskName, first.taskName);
  failRefresh = true;
  assert.equal(await client.refresh(), 'uncertain');
  assert.equal(client.remote, undefined);
  assert.equal(client.reconcile(), 'refresh_required');
  assert.equal(client.canSubmit, false);
  assert.deepEqual(client.rows, [{ ...first, estimatedHours: 7 }, { ...second, taskName: '내 작업' }]);
  failRefresh = false;
  assert.equal(await client.refresh(), 'reconcile');
  assert.equal(client.reconcile(), 'ready');
  assert.equal(client.canSubmit, true);
  assert.deepEqual(client.rows, [ack(first, { taskName: '다른 사람의 제목', estimatedHours: 7 }), { ...second, taskName: '내 작업' }]);
  assert.equal(await client.save(), 'saved');
  assert.equal(client.dirty, false);
});

test('412 preserves a reversal to the original value until explicit reconciliation', async () => {
  for (const commitBeforeResponse of [true, false]) {
    const pending = deferred();
    let latest = [first, second];
    const client = new AssignmentsClient(() => session, async (_url, init) =>
      init.method === 'GET' ? response(latest) : pending.promise);
    assert.equal(await client.refresh(), 'ready');
    assert.equal(client.edit(1, { estimatedHours: 7 }), true);
    const saving = client.save();
    if (commitBeforeResponse) assert.equal(client.edit(1, { estimatedHours: 3 }), true);
    // A competing write independently stored exactly the submitted value.
    latest = [ack(first, { estimatedHours: 7 }), second];
    pending.resolve(new Response(null, { status: 412 }));
    assert.equal(await saving, 'conflict');
    if (!commitBeforeResponse) assert.equal(client.edit(1, { estimatedHours: 3 }), true);
    assert.equal(client.dirty, true);
    assert.equal(await client.refresh(), 'reconcile');
    assert.deepEqual(client.remote, latest);
    assert.deepEqual(client.rows, [first, second]);
    assert.equal(client.canSave, false);
    assert.equal(client.reconcile(), 'ready');
    assert.deepEqual(client.rows, [ack(first), second]);
    assert.equal(client.canSave, true);
    client.dispose();
  }
});

test('partial acknowledgement is uncertain, and readback of a committed batch preserves local reversals', async () => {
  const pending = deferred();
  let latest = [first, second];
  let patchCount = 0;
  const client = new AssignmentsClient(() => session, async (_url, init) => {
    if (init.method === 'GET') return response(latest);
    patchCount++;
    return pending.promise;
  });
  await client.refresh();
  client.editMany([{ id: 1, patch: { estimatedHours: 7 } }, { id: 2, patch: { taskName: '전송' } }]);
  const saving = client.save();
  client.edit(1, { estimatedHours: first.estimatedHours });
  latest = [ack(first, { estimatedHours: 7 }), ack(second, { taskName: '전송' })];
  pending.resolve(response(latest.slice(1)));
  assert.equal(await saving, 'uncertain');
  assert.equal(client.canSubmit, false);
  assert.equal(await client.save(), 'refresh_required');
  assert.equal(patchCount, 1);
  assert.equal(client.rows[0].version, '0');
  assert.equal(await client.refresh(), 'ready');
  assert.equal(client.canSubmit, true);
  assert.deepEqual(client.rows, [ack(first), latest[1]]);
  assert.equal(client.dirty, true);
});

test('a new account cannot see, submit or silently replace old owner drafts', async () => {
  let active = session;
  const client = new AssignmentsClient(() => active, async () => response([first, second]));
  await client.refresh();
  client.edit(1, { taskName: '원래 사용자의 초안' });
  active = { userId: 'another', csrf: 'b'.repeat(64) };
  assert.deepEqual(client.rows, []);
  assert.equal(client.remote, undefined);
  assert.equal(client.canEdit, false);
  assert.equal(await client.save(), 'unauthorized');
  assert.equal(await client.refresh(), 'dirty');
  active = session;
  assert.equal(client.rows[0].taskName, '원래 사용자의 초안');
});

test('the full bounded list remains editable and all dirty rows fit one save', async () => {
  const base = Array.from({ length: 1000 }, (_, offset) => ({ ...first, id: offset + 1 }));
  const client = new AssignmentsClient(() => session, async (_url, init) => {
    if (init.method === 'GET') return response(base);
    const sent = JSON.parse(init.body).changes;
    assert.equal(sent.length, 1000);
    return response(sent.map(row => ack(row)));
  });
  assert.equal(parseAssignmentRows([...base, { ...first, id: 1001 }]), undefined);
  assert.equal(await client.refresh(), 'ready');
  assert.equal(client.rows.length, 1000);
  assert.equal(client.editMany(base.map(row => ({ id: row.id, patch: { estimatedHours: 11 } }))), true);
  assert.equal(await client.save(), 'saved');
  assert.equal(client.rows[999].estimatedHours, 11);
  assert.equal(client.dirty, false);
});

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return 'http://127.0.0.1:' + server.address().port;
}

test('gateway authenticates assignments, binds current CSRF, validates full batches, and does not pass private upstream fields', async t => {
  let committed = [first, second];
  let forwards = 0;
  let invalidReply = false;
  const send = (res, body, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const backend = await listen(t, createServer(async (req, res) => {
    if (req.url === '/auth/login-jwt') {
      req.resume();
      res.setHeader('Set-Cookie', 'ACCESS_TOKEN=a.b.c; HttpOnly');
      send(res, { resultCode: '200' }); return;
    }
    if (req.url === '/auth/me') {
      send(res, { resultCode: '200', resultVO: { id: 'fixture', name: 'Fixture user', roles: ['ROLE_USER'] } }); return;
    }
    assert.equal(req.url, '/stempeed/assignments');
    assert.equal(req.headers.cookie, 'ACCESS_TOKEN=a.b.c');
    assert.equal(req.headers.authorization, undefined);
    forwards++;
    if (req.method === 'PATCH') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const changes = JSON.parse(body).changes;
      assert.equal(changes.length, 2);
      if (invalidReply) { send(res, { rows: [ack(changes[0])] }); return; }
      committed = changes.map(row => ack(row));
    }
    send(res, { rows: invalidReply ? [{ ...committed[0], assigneeId: 'not forwarded' }] : committed });
  }));
  const origin = await listen(t, createEgovDevServer({ auth: true, editor: true, backend }));
  const auth = origin + '/api/egov/auth/';
  const anon = await fetch(auth + 'session', { headers: { 'X-Stempeed-Request': '1' } });
  const login = await fetch(auth + 'login', {
    method: 'POST', headers: { Cookie: anon.headers.getSetCookie()[0].split(';')[0], Origin: origin,
      'Content-Type': 'application/json', 'X-Stempeed-Request': '1', 'X-Stempeed-CSRF': (await anon.json()).csrf },
    body: JSON.stringify({ id: 'fixture', password: 'A'.repeat(43) + '=' }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0].split(';')[0];
  const { csrf } = await login.json();
  const headers = { Cookie: cookie, 'X-Stempeed-Request': '1', 'X-Stempeed-CSRF': csrf };
  const get = () => fetch(auth + 'assignments', { headers });
  const patch = (changes, extra = {}) => fetch(auth + 'assignments', {
    method: 'PATCH', headers: { ...headers, Origin: origin, 'Content-Type': 'application/json', ...extra },
    body: JSON.stringify({ changes }),
  });
  const anonymous = await fetch(auth + 'assignments', { headers: { 'X-Stempeed-Request': '1' } });
  assert.equal(anonymous.status, 401);
  assert.equal((await fetch(auth + 'assignments', { headers: { ...headers, 'X-Stempeed-CSRF': 'x'.repeat(64) } })).status, 401);
  assert.equal((await fetch(auth + 'assignments?filter=x', { headers })).status, 404);
  assert.equal((await patch([first], { Origin: 'http://localhost' })).status, 403);
  assert.equal((await patch([first, { ...second, estimatedHours: 1000 }])).status, 400);
  assert.equal((await patch([first, first])).status, 400);
  assert.equal(forwards, 0);
  assert.deepEqual(await (await get()).json(), { rows: [first, second] });
  const updated = [{ ...first, taskName: '제목' }, { ...second, estimatedHours: 0 }];
  assert.deepEqual(await (await patch(updated)).json(), { rows: updated.map(row => ack(row)) });
  invalidReply = true;
  assert.equal((await patch(updated)).status, 502);
  assert.equal((await get()).status, 502);
});
