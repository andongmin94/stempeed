// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoardClient } from '../examples/egovframe/dist/board-client.js';
import { article, envelope, search, response, snapshot, deferred } from './fixtures/egovframe.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
test('public board fetch uses only the fixed local route and no credentials', async () => {
  let count = 0; const client = new BoardClient(async (url, init) => {
    count++; assert.ok(url.startsWith('/api/egov/board?')); assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store'); assert.ok(init.signal instanceof AbortSignal);
    return response();
  });
  assert.equal((await client.load(search())).status, 'ok'); assert.equal(count, 1);
  assert.equal(client.dataset.size, 1); assert.equal(client.dataset.dirty, false); assert.equal(client.loading, false);
});
for (const [name, failure, kind] of [
  ['network', () => { throw Error('network secret'); }, 'network'],
  ['HTTP auth', () => response({}, 401), 'http'],
  ['HTTP error', () => response({}, 500), 'http'],
  ['business auth', () => response({ resultCode: 403, resultMessage: 'secret' }), 'business'],
  ['malformed DTO', () => response({ resultCode: 200 }), 'invalid_response'],
  ['HTML', () => new Response('login HTML'), 'invalid_response'],
]) test(`${name} failure preserves the previous Dataset and pagination`, async () => {
  let fail = false;
  const client = new BoardClient(async () => fail ? failure() : response());
  await client.load(search()); const before = snapshot(client); fail = true;
  const result = await client.load({ ...search(), pageIndex: 2 });
  assert.equal(result.status, 'error'); assert.equal(result.error.kind, kind);
  assert.equal(snapshot(client), before); assert.equal(client.loading, false);
});
test('latest request wins even when the old transport ignores AbortSignal', async () => {
  const first = deferred(); const second = deferred(); let calls = 0; let oldSignal;
  const client = new BoardClient((url, init) => { calls++; if (calls === 1) oldSignal = init.signal; return calls === 1 ? first.promise : second.promise; });
  const a = client.load(search()); const b = client.load({ ...search(), pageIndex: 2 });
  assert.equal(oldSignal.aborted, true); second.resolve(response(envelope([article(20)], 2, 30)));
  assert.equal((await b).status, 'ok'); const before = snapshot(client);
  first.resolve(response()); assert.equal((await a).status, 'superseded'); assert.equal(snapshot(client), before);
});
test('completion of superseded request does not clear newer loading state', async () => {
  const a = deferred(); const b = deferred(); let n = 0;
  const client = new BoardClient(() => ++n === 1 ? a.promise : b.promise);
  const p = client.load(search()); const q = client.load(search()); a.resolve(response());
  assert.equal((await p).status, 'superseded'); assert.equal(client.loading, true);
  b.resolve(response()); await q; assert.equal(client.loading, false);
});
test('explicit cancellation preserves data and cannot later become a timeout', async () => {
  const pending = deferred(); const client = new BoardClient(() => pending.promise, 10);
  const load = client.load(search()); client.cancel(); assert.equal(client.loading, false);
  await delay(25); pending.resolve(response());
  assert.equal((await load).status, 'cancelled'); assert.equal(client.dataset.size, 0);
});
test('native cooperative abort produces timeout and preserves the last success', async () => {
  let wait = false;
  const client = new BoardClient((url, init) => wait ? new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
  }) : Promise.resolve(response()), 15);
  await client.load(search()); const before = snapshot(client); wait = true;
  const result = await client.load(search()); assert.equal(result.status, 'error'); assert.equal(result.error.kind, 'timeout');
  assert.equal(snapshot(client), before);
});
test('a local mutation while fetching prevents even a valid response from replacing rows', async () => {
  const pending = deferred(); let wait = false;
  const client = new BoardClient(() => wait ? pending.promise : Promise.resolve(response()));
  await client.load(search()); wait = true; const load = client.load(search());
  client.dataset.update(client.dataset.rows[0].id, { title: 'local change' }); const before = snapshot(client);
  pending.resolve(response()); assert.equal((await load).status, 'conflict'); assert.equal(snapshot(client), before);
});
test('revision conflict survives accept/reject returning Dataset to clean', async () => {
  const pending = deferred(); let wait = false;
  const client = new BoardClient(() => wait ? pending.promise : Promise.resolve(response()));
  await client.load(search()); wait = true; const load = client.load(search());
  client.dataset.update(client.dataset.rows[0].id, { title: 'edit' }); client.dataset.rejectChanges();
  const before = snapshot(client); pending.resolve(response());
  assert.equal((await load).status, 'conflict'); assert.equal(snapshot(client), before);
});
test('dirty Dataset blocks another query without making a request', async () => {
  let calls = 0; const client = new BoardClient(async () => { calls++; return response(); });
  await client.load(search()); client.dataset.update(client.dataset.rows[0].id, { title: 'edit' });
  assert.equal((await client.load(search())).status, 'conflict'); assert.equal(calls, 1);
});
test('subscriber failure is reported as committed and never triggers a second request', async () => {
  let calls = 0; const client = new BoardClient(async () => { calls++; return response(); });
  client.dataset.subscribe(() => { throw Error('notification'); });
  const result = await client.load(search()); assert.equal(result.status, 'notification_error');
  assert.equal(client.dataset.size, 1); assert.equal(client.page.total, 1); assert.equal(calls, 1);
});
test('dispose aborts pending work and prevents new requests', async () => {
  const pending = deferred(); let calls = 0;
  const client = new BoardClient(() => { calls++; return pending.promise; });
  const load = client.load(search()); client.dispose(); client.dispose(); pending.resolve(response());
  assert.equal((await load).status, 'disposed'); assert.equal((await client.load(search())).status, 'disposed'); assert.equal(calls, 1);
});
test('bad query does not invalidate an already pending valid request', async () => {
  const pending = deferred(); const client = new BoardClient(() => pending.promise); const load = client.load(search());
  await assert.rejects(client.load({ ...search(), pageIndex: 0 }), RangeError);
  pending.resolve(response()); assert.equal((await load).status, 'ok');
});
test('timeouts are bounded and cannot use NaN or unsafe ranges', () => {
  for (const ms of [0, -1, NaN, 0.5, 120001]) assert.throws(() => new BoardClient(undefined, ms), RangeError);
});
